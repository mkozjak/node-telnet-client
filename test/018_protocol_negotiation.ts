import { expect } from 'chai'
import { Duplex } from 'stream'
import { ConnectOptions, Telnet } from '../src'

describe('Telnet negotiation', () => {
  let connection: Telnet
  let socket: Duplex
  let writes: string[]

  async function connect(options: ConnectOptions = {}): Promise<void> {
    await connection.connect({ sock: socket, echoLines: 0, ...options })
  }

  function receive(hex: string): void {
    socket.emit('data', Buffer.from(hex, 'hex'))
  }

  beforeEach(() => {
    connection = new Telnet()
    writes = []
    socket = new Duplex({
      read(): void {},
      write(chunk: Buffer, _encoding, callback): void {
        writes.push(chunk.toString('hex'))
        callback()
      }
    })
  })

  afterEach(() => { socket.destroy() })

  it('handles fragmented option commands interleaved with command output', async () => {
    await connect({ encoding: 'latin1', shellPrompt: '> ', terminalWidth: 80, terminalHeight: 24 })
    const response = connection.exec('status')
    receive('61ff')
    receive('fd')
    receive('1f62ff')
    receive('ff633e20')
    expect(await response).to.equal('abÿc')
    expect(writes.slice(1)).to.deep.equal(['fffb1ffffa1f00500018fff0'])
  })

  it('reports the configured terminal type after a split SEND and ignores later requests after DONT', async () => {
    await connect({ terminalType: 'VT100' })
    receive('fffd18')
    receive('fffa1801ff')
    receive('f0')
    receive('fffe18fffa1801fff0')
    expect(writes).to.deep.equal(['fffb18', 'fffa18005654313030fff0', 'fffc18'])
  })

  it('sends only configured NEW-ENVIRON values and escapes reserved characters', async () => {
    await connect({ environment: { USER: 'test\x01', TERM: 'VT100' } })
    receive('fffd27')
    // Request USER and an unknown variable as USERVARs.
    receive('fffa27010355534552034f544845')
    receive('52fff0')
    expect(writes).to.deep.equal([
      'fffb27',
      'fffa2700035553455201746573740201034f54484552fff0'
    ])
  })

  it('answers a request for all configured variables and declines unconfigured negotiation', async () => {
    await connect({ environment: { USER: 'test' } })
    receive('fffd27fffa2701fff0')
    expect(writes).to.deep.equal(['fffb27', 'fffa270000555345520174657374fff0'])

    await connect()
    receive('fffd27fffa2701fff0')
    expect(writes.slice(2)).to.deep.equal(['fffc27'])
  })
})
