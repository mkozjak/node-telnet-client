const IAC = 255
const SB = 250
const SE = 240

export const WILL = 251
export const WONT = 252
export const DO = 253
export const DONT = 254
export const TERMINAL_TYPE = 24
export const NAWS = 31
export const NEW_ENVIRON = 39

export function subnegotiation(option: number, payload: Iterable<number>): Buffer {
  const bytes = [IAC, SB, option]
  for (const byte of payload) {
    bytes.push(byte)
    if (byte === IAC) bytes.push(IAC)
  }
  bytes.push(IAC, SE)
  return Buffer.from(bytes)
}

export class Protocol {
  private state: 'data' | 'command' | 'option' | 'suboption' | 'subdata' | 'subcommand' = 'data'
  private command = 0
  private option = 0
  private payload: number[] = []
  private overflow = false

  read(chunk: Buffer, onOption: (command: number, option: number) => void,
    onSubnegotiation: (option: number, payload: number[]) => void): Buffer | null {
    if (this.state === 'data' && !chunk.includes(IAC)) return chunk

    const data = Buffer.allocUnsafe(chunk.length)
    let length = 0
    for (const byte of chunk) {
      switch (this.state) {
        case 'data':
          if (byte === IAC) this.state = 'command'
          else data[length++] = byte
          break
        case 'command':
          if (byte === SB) this.state = 'suboption'
          else if (byte >= WILL && byte <= DONT) {
            this.command = byte
            this.state = 'option'
          }
          else {
            if (byte === IAC) data[length++] = byte
            this.state = 'data'
          }
          break
        case 'option':
          this.state = 'data'
          onOption(this.command, byte)
          break
        case 'suboption':
          this.option = byte
          this.state = 'subdata'
          break
        case 'subdata':
          if (byte === IAC) this.state = 'subcommand'
          else this.append(byte)
          break
        case 'subcommand':
          if (byte === IAC) {
            this.append(byte)
            this.state = 'subdata'
          }
          else {
            const payload = this.payload
            const valid = !this.overflow && byte === SE
            this.state = 'data'
            this.payload = []
            this.overflow = false
            if (valid) onSubnegotiation(this.option, payload)
          }
          break
      }
    }

    return length ? data.subarray(0, length) : null
  }

  private append(byte: number): void {
    // Limit incomplete subnegotiations independently of the response buffer.
    if (this.payload.length < 65536) this.payload.push(byte)
    else this.overflow = true
  }
}

const VAR = 0
const VALUE = 1
const ESC = 2
const USERVAR = 3

export function environmentResponse(request: number[], values: ReadonlyMap<string, string>): Buffer | null {
  const names: Array<{ type: number; bytes: number[] }> = []
  for (let i = 0; i < request.length; i++) {
    const byte = request[i]
    if (byte === VAR || byte === USERVAR) names.push({ type: byte, bytes: [] })
    else {
      const field = names[names.length - 1]
      if (!field || byte === VALUE) return null
      if (byte === ESC) {
        if (++i === request.length) return null
        field.bytes.push(request[i])
      }
      else field.bytes.push(byte)
    }
  }

  const response = [0] // IS
  const emitted = new Set<string>()
  const append = (bytes: Iterable<number>): void => {
    for (const byte of bytes) {
      if (byte <= USERVAR) response.push(ESC)
      response.push(byte)
    }
  }

  const add = (name: string, type: number): void => {
    const key = type + ':' + name
    if (emitted.has(key)) return
    emitted.add(key)
    response.push(type)
    append(Buffer.from(name))
    if (values.has(name)) {
      response.push(VALUE)
      append(Buffer.from(values.get(name)))
    }
  }

  if (!names.length) {
    for (const name of values.keys()) add(name, VAR)
  }
  for (const { type, bytes } of names) {
    if (bytes.length) add(Buffer.from(bytes).toString(), type)
    else {
      for (const name of values.keys()) add(name, type)
    }
  }
  return subnegotiation(NEW_ENVIRON, response)
}
