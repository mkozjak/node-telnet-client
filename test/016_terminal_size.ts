import { expect } from 'chai'
import { Duplex } from 'stream'
import { Telnet } from '../src'

describe('terminal size negotiation', () => {
  const requestWindowSize = Buffer.from('fffd1f', 'hex')
  const disableWindowSize = Buffer.from('fffe1f', 'hex')
  let connection: Telnet
  let socket: Duplex
  let writes: string[]

  beforeEach(() => {
    connection = new Telnet()
    writes = []
    socket = Object.assign(new Duplex({
      read(): void {},
      write(chunk: Buffer, _encoding, callback): void {
        if (chunk.length > 0) writes.push(chunk.toString('hex'))
        callback()
      }
    }), { setTimeout(): void {} })
  })

  afterEach(() => { socket.destroy() })

  it('refuses window size negotiation when dimensions are missing', async () => {
    await connection.connect({ sock: socket, terminalWidth: 80 })
    socket.emit('data', requestWindowSize)

    expect(writes).to.deep.equal(['fffc1f'])
  })

  it('reports the latest dimensions and escapes every IAC byte', async () => {
    connection.setTerminalSize(80, 24)
    await connection.connect({ sock: socket })
    connection.setTerminalSize(0x01ff, 0xff02)
    expect(writes).to.deep.equal([])

    socket.emit('data', requestWindowSize)
    socket.emit('data', requestWindowSize)
    expect(writes).to.deep.equal(['fffb1ffffa1f01ffffffff02fff0'])

    connection.setTerminalSize(256, 1)
    expect(writes[1]).to.equal('fffa1f01000001fff0')
    expect(writes).to.have.lengthOf(2)
  })

  it('stops sending updates when disabled and reports the latest size when enabled again', async () => {
    await connection.connect({ sock: socket, terminalWidth: 80, terminalHeight: 24 })
    socket.emit('data', requestWindowSize)
    socket.emit('data', disableWindowSize)
    connection.setTerminalSize(120, 40)
    expect(writes).to.deep.equal(['fffb1ffffa1f00500018fff0', 'fffc1f'])

    socket.emit('data', requestWindowSize)
    expect(writes[2]).to.equal('fffb1ffffa1f00780028fff0')
    expect(writes).to.have.lengthOf(3)
  })

  it('rejects invalid values for either dimension without changing the configured size', async () => {
    await connection.connect({ sock: socket, terminalWidth: 65535, terminalHeight: 1 })

    for (const invalid of [-1, 0, 1.5, 65536, NaN, Infinity]) {
      expect(() => connection.setTerminalSize(invalid, 24)).to.throw(RangeError)
      expect(() => connection.setTerminalSize(80, invalid)).to.throw(RangeError)
    }

    socket.emit('data', requestWindowSize)
    expect(writes).to.deep.equal(['fffb1ffffa1fffffffff0001fff0'])
  })
})
