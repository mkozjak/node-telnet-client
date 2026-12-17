import { EventEmitter } from 'events'
import { createConnection, Socket, SocketConnectOpts } from 'net'
import { asCallback, Callback, search, Stream } from './utils'
import { StringDecoder } from 'string_decoder'

export type TelnetState = null | 'end' | 'failedlogin' | 'getprompt' | 'login' | 'ready' | 'response' | 'standby' | 'start';

export type EscapeHandler = (escapeSequence: string) => string | null

export interface ExecOptions {
  echoLines?: number;
  execTimeout?: number;
  failedLoginMatch?: string | RegExp;
  irs?: string;
  loginPrompt?: string | RegExp;
  maxBufferLength?: number;
  newlineReplace?: string;
  ors?: string;
  shellPrompt?: string | RegExp;
  stripControls?: boolean;
  timeout?: number;
}

export interface SendOptions {
  maxBufferLength?: number;
  newlineReplace?: string;
  ors?: string;
  shellPrompt?: string | RegExp;
  stripControls?: boolean;
  timeout?: number;
  waitFor?: string | RegExp | false;
  /** @deprecated */
  waitfor?: string | RegExp | false;
  sendTimeout?: number;
}

export interface ConnectOptions extends SendOptions {
  debug?: boolean;
  echoLines?: number;
  encoding?: BufferEncoding;
  escapeHandler?: EscapeHandler;
  execTimeout?: number;
  extSock?: any;
  failedLoginMatch?: string | RegExp;
  host?: string;
  /** @deprecated */
  initialCTRLC?: boolean;
  initialCtrlC?: boolean;
  initialLFCR?: boolean;
  irs?: string;
  localAddress?: string;
  loginPrompt?: string | RegExp;
  maxEndWait?: number,
  negotiationMandatory?: boolean;
  pageSeparator?: string | RegExp;
  password?: string;
  passwordPrompt?: string | RegExp;
  port?: number;
  sock?: Socket;
  socketConnectOptions?: SocketConnectOpts;
  stripShellPrompt?: boolean;
  terminalHeight?: number;
  terminalWidth?: number;
  username?: string;
  disableLogon?: boolean;
}

const defaultOptions: ConnectOptions = {
  debug: false,
  echoLines: 1,
  encoding: 'ascii',
  execTimeout: 2000,
  host: '127.0.0.1',
  initialCtrlC: false,
  initialLFCR: false,
  irs: '\r\n',
  localAddress: '',
  loginPrompt: /login[: ]*$/i,
  maxBufferLength: 1048576,
  maxEndWait: 250,
  negotiationMandatory: true,
  ors: '\n',
  pageSeparator: '---- More',
  password: 'guest',
  passwordPrompt: /password[: ]*$/i,
  port: 23,
  sendTimeout: 2000,
  shellPrompt: /(?:\/ )?#\s/,
  stripControls: false,
  stripShellPrompt: true,
  timeout: 2000,
  username: 'root',
  waitFor: false,
  disableLogon: false
}

Object.freeze(defaultOptions)

function validTerminalSize(size: number): boolean {
  return Number.isInteger(size) && size > 0 && size <= 0xffff
}

export class Telnet extends EventEmitter {
  private dataResolver: { resolve: (data: string | null) => void; reject: (error: Error) => void }
  private endEmitted = false
  private inputBuffer: string = ''
  private loginPromptReceived = false
  private opts: ConnectOptions = Object.assign(Object.create(null), defaultOptions)
  private pendingData: string[] = []
  private pendingDataHead = 0
  private pendingDataLength = 0
  private pendingDataOverflow = false
  private response: string[] = undefined
  private socket: Socket | null = null
  private state: TelnetState = null
  private decoder: StringDecoder = null
  private parserDecoder: StringDecoder = null
  private windowSizeNegotiated = false

  constructor() {
    super()

    this.on('data', data => this.pushNextData(data))
    this.on('end', () => {
      const remaining = this.decoder.end()

      if (remaining)
        this.pushNextData(remaining)

      this.pushNextData(null)
      this.state = 'end'
    })
  }

  private pushNextData(data: any): void {
    if (this.pendingDataOverflow) return

    if (data instanceof Buffer) {
      data = this.decoder.write(data)
      if (!data) return
    }
    else if (data != null)
      data = data.toString()

    if (data != null && data.length + this.pendingDataLength > this.maxBufferLength) {
      if (this.dataResolver) {
        this.dataResolver.reject(new Error('nextData buffer limit exceeded'))
        this.dataResolver = undefined
      }
      else
        this.pendingDataOverflow = true
      return
    }

    const chunks = data ? data.split(/(?<=\n)/) : [data]

    if (this.dataResolver) {
      this.dataResolver.resolve(chunks.shift())
      this.dataResolver = undefined
    }

    for (const chunk of chunks) {
      if (!chunk) continue
      this.pendingData.push(chunk)
      this.pendingDataLength += chunk.length
    }
  }

  async nextData(): Promise<string | null> {
    if (this.pendingDataHead < this.pendingData.length) {
      const data = this.pendingData[this.pendingDataHead]
      this.pendingData[this.pendingDataHead++] = undefined
      this.pendingDataLength -= data.length
      if (this.pendingDataHead * 2 >= this.pendingData.length) {
        this.pendingData = this.pendingData.slice(this.pendingDataHead)
        this.pendingDataHead = 0
      }
      return data
    }
    if (this.pendingDataOverflow) {
      this.pendingDataOverflow = false
      throw new Error('nextData buffer limit exceeded')
    }
    if (this.state === 'end')
      return null

    return new Promise<string>((resolve, reject) => this.dataResolver = { resolve, reject })
  }

  connect(opts: any = {}): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let connectionPending = true
      const settle = (): void => {
        connectionPending = false
        this.removeListener('failedlogin', failedLogin)
      }
      const rejectIt = (reason: Error): void => { settle(); reject(reason) }
      const resolveIt = (): void => { settle(); resolve() }
      const failedLogin = (): void => rejectIt(new Error('Failed login'))

      Object.assign(this.opts, opts ?? {})
      this.windowSizeNegotiated = false
      this.opts.initialCtrlC = opts?.initialCtrlC ?? opts?.initialCTRLC ?? this.opts.initialCtrlC
      this.opts.extSock = opts?.sock ?? opts?.extSock
      this.inputBuffer = ''
      this.loginPromptReceived = false
      this.endEmitted = false
      this.decoder = new StringDecoder(this.opts.encoding)
      this.parserDecoder = new StringDecoder(this.opts.encoding)
      const eventDecoder = new StringDecoder(this.opts.encoding)
      const debug = (message: string): void => {
        if (this.opts.debug) console.error('[telnet-client] ' + message)
      }

      // If socket is provided and in good state, just reuse it.
      if (this.opts.extSock) {
        if (!Telnet.checkSocket(this.opts.extSock))
          return rejectIt(new Error('socket invalid'))

        this.socket = this.opts.extSock
        this.state = 'ready'
        debug('Reusing the supplied socket')
        this.emit('ready')

        resolveIt()
      }
      else {
        this.socket = createConnection({
          port: this.opts.port,
          host: this.opts.host,
          localAddress: this.opts.localAddress,
          ...this.opts.socketConnectOptions
        }, () => {
          this.state = this.opts.shellPrompt ? 'start' : 'standby'
          debug('TCP connection established')
          if (!this.opts.negotiationMandatory || !this.opts.shellPrompt) resolveIt()
          this.emit('connect')

          if (this.opts.initialCtrlC === true) this.socket.write('\x03')
          if (this.opts.initialLFCR === true) this.socket.write('\r\n')
        })
      }

      const socket = this.socket
      socket.setMaxListeners(Math.max(15, socket.getMaxListeners()))

      if (connectionPending) this.once('failedlogin', failedLogin)

      socket.setTimeout(this.opts.timeout, () => {
        if (socket !== this.socket && !connectionPending) return
        if (connectionPending) {
          const error = new Error('Cannot connect')
          debug('Connection timed out before the shell was ready')
          rejectIt(error)
          socket.destroy()

          if (this.listenerCount('error') > 0) this.emit('error', error)
          return
        }

        debug('Socket inactivity timeout')
        this.emit('timeout')
      })

      socket.on('data', data => {
        if (socket !== this.socket) return
        if (this.state === 'standby' || !this.opts.negotiationMandatory) {
          if (this.opts.newlineReplace) {
            const text = eventDecoder.write(data)
            if (text) this.emit('data', Buffer.from(this.decode(text), this.opts.encoding))
          }
          else this.emit('data', data)
        }

        const isReady: boolean[] = []
        this.parseData(data, isReady)
        if (isReady[0]) {
          debug('Shell prompt matched')
          if (connectionPending) resolveIt()
        }
      })

      socket.on('error', (error: NodeJS.ErrnoException) => {
        debug('Socket error' + (error.code ? ' (' + error.code + ')' : ''))
        if (this.listenerCount('error') > 0)
          this.emit('error', error)

        if (connectionPending)
          rejectIt(error)
      })

      const finishInput = (): void => {
        if (this.endEmitted) return
        const remaining = eventDecoder.end()
        if (remaining) this.emit('data', Buffer.from(this.decode(remaining), this.opts.encoding))

        this.endEmitted = true
        this.emit('end')
      }
      socket.on('end', () => {
        if (socket === this.socket) finishInput()

        if (connectionPending) rejectIt(new Error('Socket ends'))
      })

      socket.on('close', () => {
        debug('Socket closed')
        if (socket === this.socket) {
          finishInput()
          this.emit('close')
        }

        if (connectionPending) rejectIt(new Error('Socket closes'))
      })
    })
  }

  async shell(callback?: Callback<Stream>): Promise<Stream> {
    return asCallback(new Promise(resolve => {
      resolve(new Stream(this.socket))
    }), callback)
  }

  async exec(cmd: Buffer | string, opts?: ExecOptions | Callback<string>, callback?: Callback<string>): Promise<string> {
    if (typeof opts === 'function') {
      callback = opts
      opts = undefined
    }

    return asCallback(new Promise((resolve, reject) => {
      const socket = this.socket
      if (!socket?.writable)
        return reject(new Error('socket not writable'))
      if (this.state === 'response')
        return reject(new Error('exec already in progress'))

      Object.assign(this.opts, opts || {})
      let timer: ReturnType<typeof setTimeout>
      let settled = false
      const finish = (error?: Error, response?: string): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.removeListener('responseready', onResponse)
        this.removeListener('bufferexceeded', onBufferExceeded)
        socket.removeListener('close', onClose)

        this.inputBuffer = ''
        this.response = undefined
        this.parserDecoder = new StringDecoder(this.opts.encoding)
        if (this.state === 'response') this.state = 'standby'
        if (error) reject(error)
        else resolve(response)
      }
      const onResponse = (): void => {
        finish(undefined, this.response.join(this.opts.newlineReplace || '\n'))
      }
      const onBufferExceeded = (): void => {
        if (this.inputBuffer) finish(undefined, this.inputBuffer)
        else finish(new Error('response not received'))
      }
      const onClose = (): void => finish(new Error('Socket closes'))

      this.inputBuffer = ''
      this.state = 'response'
      this.once('responseready', onResponse)
      this.once('bufferexceeded', onBufferExceeded)
      socket.once('close', onClose)
      if (this.opts.execTimeout)
        timer = setTimeout(() => finish(new Error('response not received')), this.opts.execTimeout)

      try {
        socket.write(this.appendSeparator(cmd, this.opts.ors), error => {
          if (error) finish(error)
          else this.emit('writedone')
        })
      }
      catch (error) {
        finish(error)
      }
    }), callback)
  }

  async send(data: Buffer | string, opts?: SendOptions | Callback<string>, callback?: Callback<string>): Promise<string> {
    if (typeof opts === 'function') return this.send(data, undefined, opts)

    return this.write(this.appendSeparator(data, opts?.ors ?? this.opts.ors), opts, callback)
  }

  private appendSeparator(data: Buffer | string, separator: string): Buffer | string {
    return Buffer.isBuffer(data) ? Buffer.concat([data, Buffer.from(separator)]) : data + separator
  }

  async write(data: Buffer | string, opts?: SendOptions | Callback<string>, callback?: Callback<string>): Promise<string> {
    if (typeof opts === 'function') return this.write(data, undefined, opts)

    return asCallback(new Promise((resolve, reject) => {
      const { waitFor: defaultWaitFor, sendTimeout: defaultSendTimeout } = this.opts
      const { waitFor, waitfor, sendTimeout, timeout, ...options } = opts || {}
      Object.assign(this.opts, options)
      const socket = this.socket
      if (socket?.writable) {
        const responseTimeout = sendTimeout ?? timeout ?? defaultSendTimeout
        const pattern = waitFor ?? waitfor ?? defaultWaitFor
        const maxBufferLength = this.maxBufferLength
        let response = ''
        let sendTimer: ReturnType<typeof setTimeout>
        let settled = false
        const cleanup = (): void => {
          settled = true
          clearTimeout(sendTimer)
          socket.removeListener('data', sendHandler)
          socket.removeListener('close', complete)
        }
        const decoder = new StringDecoder(this.opts.encoding)
        const complete = (): void => {
          cleanup()
          response += this.decode(decoder.end())
          if (response.length > maxBufferLength)
            reject(new Error('response buffer limit exceeded'))
          else if (pattern && search(response, pattern) < 0)
            reject(new Error('waitFor pattern not received'))
          else if (response === '')
            reject(new Error('response not received'))
          else
            resolve(response)
        }
        const sendHandler = (data: Buffer): void => {
          const text = decoder.write(data)
          if (!text) return

          const decoded = this.decode(text)
          if (response.length + decoded.length > maxBufferLength) {
            cleanup()
            reject(new Error('response buffer limit exceeded'))
            return
          }
          response += decoded

          if (pattern ? search(response, pattern) >= 0 : !responseTimeout) {
            cleanup()
            resolve(response)
          }
        }

        socket.on('data', sendHandler)
        socket.once('close', complete)

        try {
          socket.write(data, error => {
            if (settled) return
            if (error) {
              cleanup()
              reject(error)
              return
            }
            if (responseTimeout)
              sendTimer = setTimeout(complete, responseTimeout)
          })
        }
        catch (e) {
          cleanup()
          reject(new Error('send data failed'))
        }
      }
      else {
        reject(new Error('socket not writable'))
      }
    }), callback)
  }

  getSocket(): Socket | null {
    return this.socket
  }

  setTerminalSize(width: number, height: number): void {
    if (!validTerminalSize(width) || !validTerminalSize(height))
      throw new RangeError('Terminal width and height must be integers between 1 and 65535')

    this.opts.terminalWidth = width
    this.opts.terminalHeight = height

    if (this.windowSizeNegotiated && this.socket?.writable)
      this.socket.write(Buffer.from(this.windowSizeResponse(), 'hex'))
  }

  private windowSizeResponse(): string {
    const dimensions = Buffer.alloc(4)
    dimensions.writeUInt16BE(this.opts.terminalWidth, 0)
    dimensions.writeUInt16BE(this.opts.terminalHeight, 2)

    return 'fffa1f' + Array.from(dimensions, byte =>
      byte === 255 ? 'ffff' : byte.toString(16).padStart(2, '0')).join('') + 'fff0'
  }

  end(): Promise<void> {
    return new Promise(resolve => {
      let timer = setTimeout(() => {
        timer = undefined

        if (!this.endEmitted) {
          this.endEmitted = true
          this.emit('end')
        }

        resolve()
      }, this.opts.maxEndWait)

      this.socket.end(() => {
        if (timer) {
          clearTimeout(timer)
          timer = undefined
          resolve()
        }
      })
    })
  }

  destroy(): Promise<void> {
    return new Promise(resolve => {
      this.socket.destroy()
      resolve()
    })
  }

  parseData(chunk: Buffer, isReady?: boolean[]): Buffer {
    if (chunk[0] === 255 && chunk[1] !== 255)
      chunk = this.negotiate(chunk)

    if (this.state === 'start')
      this.state = 'getprompt'

    if (this.state === 'getprompt') {
      if (!chunk) return chunk

      const text = this.parserDecoder.write(chunk)
      if (!text) return chunk

      this.inputBuffer += this.decode(text)
      const decodedData = this.inputBuffer
      const promptIndex = search(decodedData, this.opts.shellPrompt)

      if (search(decodedData, this.opts.failedLoginMatch) >= 0) {
        this.inputBuffer = ''
        this.state = 'failedlogin'
        this.emit('failedlogin', decodedData)
        this.destroy().finally()
      }
      else if (!this.opts.disableLogon && !this.loginPromptReceived
        && search(decodedData, this.opts.loginPrompt) >= 0) {
        this.inputBuffer = ''
        this.loginPromptReceived = true
        this.login('username')
      }
      else if (!this.opts.disableLogon && search(decodedData, this.opts.passwordPrompt) >= 0) {
        this.inputBuffer = ''
        this.login('password')
      }
      else if (promptIndex >= 0) {
        const shellPrompt = this.opts.shellPrompt instanceof RegExp ?
          decodedData.substring(promptIndex) : this.opts.shellPrompt

        this.state = 'standby'
        this.inputBuffer = ''
        this.loginPromptReceived = false
        this.emit('ready', shellPrompt)
        isReady?.push(true)
      }
      else if (decodedData.length > this.maxBufferLength)
        this.inputBuffer = decodedData.slice(decodedData.length - this.maxBufferLength)
    }
    else if (this.state === 'response') {
      const text = chunk ? this.parserDecoder.write(chunk) : ''
      if (!text) return null

      const stringData = this.decode(text)

      const remaining = this.maxBufferLength - this.inputBuffer.length
      if (stringData.length > remaining) {
        this.inputBuffer += stringData.slice(0, Math.max(remaining, 0))
        const partial = Buffer.from(this.inputBuffer, this.opts.encoding)
        this.emit('bufferexceeded')
        return partial
      }

      this.inputBuffer += stringData

      const promptIndex = search(this.inputBuffer, this.opts.shellPrompt)

      if (promptIndex < 0 && stringData?.length > 0) {
        if (search(stringData, this.opts.pageSeparator) >= 0)
          this.socket.write(Buffer.from('20', 'hex'))

        return null
      }

      const response = this.inputBuffer.split(this.opts.irs)

      for (let i = response.length - 1; i >= 0; --i) {
        if (search(response[i], this.opts.pageSeparator) >= 0) {
          response[i] = response[i].replace(this.opts.pageSeparator, '')

          if (response[i].length === 0)
            response.splice(i, 1)
        }
      }

      if (this.opts.echoLines === 1) response.shift()
      else if (this.opts.echoLines > 1) response.splice(0, this.opts.echoLines)
      else if (this.opts.echoLines < 0) response.splice(0, response.length - 2)

      // Remove prompt.
      if (this.opts.stripShellPrompt && response.length > 0) {
        const idx = response.length - 1
        response[idx] = search(response[idx], this.opts.shellPrompt) >= 0
          ? response[idx].replace(this.opts.shellPrompt, '')
          : ''
      }

      this.response = response
      chunk = null
      this.emit('responseready')
    }

    return chunk
  }

  private login(handle: 'username' | 'password'): void {
    if (this.socket.writable)
      this.socket.write(this.opts[handle] + this.opts.ors)
  }

  negotiate(chunk: Buffer): Buffer {
    /* info: http://tools.ietf.org/html/rfc1143#section-7
     * Refuse to start performing and ack the start of performance
     * DO -> WONT WILL -> DO */
    const packetLength = chunk.length

    let negData = chunk
    let cmdData = null

    for (let i = 0; i < packetLength; i += 3) {
      if (chunk[i] !== 255) {
        negData = chunk.slice(0, i)
        cmdData = chunk.slice(i)
        break
      }
    }

    const chunkHex = chunk.toString('hex')
    const defaultResponse = negData.toString('hex').replace(/fd/g, 'fc').replace(/fb/g, 'fd')
    let negResp = ''

    if (validTerminalSize(this.opts.terminalWidth) && validTerminalSize(this.opts.terminalHeight)) {
      for (let i = 0; i < negData.length * 2; i += 6) {
        switch (chunkHex.substr(i + 2, 4)) {
          case 'fd18':
            negResp += 'fffb18'
            break
          case 'fd1f':
            if (!this.windowSizeNegotiated) {
              this.windowSizeNegotiated = true
              negResp += 'fffb1f' + this.windowSizeResponse()
            }
            break
          case 'fe1f':
            if (this.windowSizeNegotiated) {
              this.windowSizeNegotiated = false
              negResp += 'fffc1f'
            }
            break
          default:
            negResp += defaultResponse.substr(i, 6)
        }
      }
    }
    else
      negResp = defaultResponse

    if (this.socket.writable)
      this.socket.write(Buffer.from(negResp, 'hex'))

    return cmdData
  }

  private static checkSocket(sock: any): boolean {
    return sock !== null &&
      typeof sock === 'object' &&
      typeof sock.pipe === 'function' &&
      sock.writable !== false &&
      typeof sock._write === 'function' &&
      typeof sock._writableState === 'object' &&
      sock.readable !== false &&
      typeof sock._read === 'function' &&
      typeof sock._readableState === 'object'
  }

  private get maxBufferLength(): number {
    const limit = this.opts.maxBufferLength
    return Number.isSafeInteger(limit) && limit >= 0 ? limit : defaultOptions.maxBufferLength
  }

  private decode(str: string): string {
    const escapeSequence = /\x1B(?:\[[^a-z\x1B\r\n\u2028\u2029]*[a-z]|.)/gi
    if (this.opts.escapeHandler) {
      str?.replace(escapeSequence, seq => {
        const response = this.opts.escapeHandler(seq)

        if (response)
          this.socket.write(response)

        return seq
      })
    }

    if (this.opts.stripControls) {
      str = str?.replace(escapeSequence, '') // Escape sequences
      str = str?.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '') // All controls except tab, lf, and cr.
    }

    if (this.opts.newlineReplace)
      str = str?.replace(/\r\r\n|\r\n?/g, this.opts.newlineReplace)

    return str
  }
}
