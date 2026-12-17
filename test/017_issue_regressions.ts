import { expect } from 'chai'
import { once } from 'events'
import { AddressInfo, createServer, Server, Socket } from 'net'
import { Duplex } from 'stream'
import { ConnectOptions, Telnet } from '../src'

describe('connection prompts', () => {
  let connection: Telnet
  let server: Server
  let peer: Socket

  beforeEach(() => { connection = new Telnet() })

  afterEach(async () => {
    await connection.destroy()
    peer.destroy()
    await new Promise<void>(resolve => server.close(() => resolve()))
  })

  async function start(options: ConnectOptions): Promise<{ connected: Promise<void> }> {
    server = createServer().listen(0, '127.0.0.1')
    await once(server, 'listening')
    const accepted = once(server, 'connection')
    const connected = connection.connect({ port: (server.address() as AddressInfo).port, ...options })
    connected.catch(() => {})
    const [socket] = await accepted
    peer = socket
    return { connected }
  }

  async function sendChunks(...chunks: string[]): Promise<void> {
    for (const chunk of chunks) {
      const received = once(connection.getSocket(), 'data')
      peer.write(chunk)
      await received
    }
  }

  it('matches literal login and shell prompts across TCP chunks', async () => {
    const { connected } = await start({
      loginPrompt: '[Login]?',
      passwordPrompt: 'Password (required):',
      shellPrompt: '[user@host]$ ',
      username: 'name',
      password: 'pass'
    })

    let reply = once(peer, 'data')
    await sendChunks('[Lo', 'gin]?')
    expect((await reply)[0].toString()).to.equal('name\n')

    reply = once(peer, 'data')
    await sendChunks('Password (', 'required):')
    expect((await reply)[0].toString()).to.equal('pass\n')

    const ready = once(connection, 'ready')
    await sendChunks('[user@', 'host]$ ')
    await connected
    expect((await ready)[0]).to.equal('[user@host]$ ')
  })

  it('rejects a failed login even if the server also displays a login prompt', async () => {
    const { connected } = await start({ loginPrompt: 'Login:', failedLoginMatch: 'Login [failed]' })
    await sendChunks('Login [fai', 'led]\r\nLogin:')
    const error = await connected.catch(error => error)
    expect(error.message).to.equal('Failed login')
  })

  it('rejects when the peer disconnects before sending a required prompt', async () => {
    const { connected } = await start({ timeout: 0 })
    peer.end()
    const error = await connected.catch(error => error)
    expect(error.message).to.equal('Socket ends')
  })

  it('allows a shell prompt after a manual login', async () => {
    const { connected } = await start({ disableLogon: true, shellPrompt: '[router> ' })
    await sendChunks('login: ', '[router', '> ')
    await connected
  })

  it('handles a negotiation-only chunk before receiving the prompt', async () => {
    const { connected } = await start({ shellPrompt: 'router> ' })
    const reply = once(peer, 'data')
    peer.write(Buffer.from([255, 253, 31]))
    expect((await reply)[0]).to.deep.equal(Buffer.from([255, 252, 31]))
    await sendChunks('router> ')
    await connected
  })

  it('sends an Enter and matches each successive interactive confirmation', async () => {
    const { connected } = await start({ shellPrompt: null, ors: '\r\n', sendTimeout: 0 })
    await connected
    for (const [command, request, prompt] of [
      ['', '\r\n', 'router> '],
      ['reboot', 'reboot\r\n', 'Save config? [y/n]'],
      ['n', 'n\r\n', 'Continue? [y/n]'],
      ['y', 'y\r\n', 'Restarting']
    ]) {
      const received = once(peer, 'data')
      const response = connection.send(command, { waitFor: prompt })
      expect((await received)[0].toString()).to.equal(request)
      const split = Math.floor(prompt.length / 2)
      await sendChunks(prompt.slice(0, split), prompt.slice(split))
      expect(await response).to.equal(prompt)
    }
  })
})

describe('command responses', () => {
  let connection: Telnet
  let socket: Duplex
  let writes: Buffer[]

  beforeEach(async () => {
    connection = new Telnet()
    writes = []
    socket = new Duplex({
      read(): void {},
      write(chunk: Buffer, _encoding, callback): void {
        writes.push(chunk)
        if (!['paged\n', ' '].includes(chunk.toString())) {
          this.emit('data', Buffer.from('look'))
          this.emit('data', Buffer.from('[ok]\r\n/ # '))
        }
        callback()
      }
    })
    await connection.connect({ extSock: socket, echoLines: 0, pageSeparator: /--More--/ })
  })

  afterEach(() => { socket.destroy() })

  it('handles a response before the write callback and preserves binary command bytes', async () => {
    const data = Buffer.from([0xaa, 0x00, 0xcd])
    expect(await connection.exec(data)).to.equal('look[ok]\n')
    expect(await connection.send(data, { waitFor: '[ok]' })).to.equal('look[ok]\r\n/ # ')
    expect(writes.map(chunk => chunk.toString('hex'))).to.deep.equal(['aa00cd0a', 'aa00cd0a'])
  })

  it('rejects an unmatched waitFor pattern after the per-call timeout', async () => {
    const listeners = socket.listenerCount('data')
    const error = await connection.write('command', { waitFor: '[missing]', timeout: 10 }).catch(error => error)
    expect(error.message).to.equal('waitFor pattern not received')
    expect(socket.listenerCount('data')).to.equal(listeners)
  })

  it('reports an unmatched waitFor through the callback alone', done => {
    connection.send('command', { waitFor: '[missing]', timeout: 10 }, error => {
      expect(error.message).to.equal('waitFor pattern not received')
      setImmediate(done)
    })
  })

  it('accepts a per-call exec timeout alias without overriding the connection default', async () => {
    const response = connection.exec('paged', { timeout: 10 })
    const error = await response.catch(error => error)
    expect(error.message).to.equal('response not received')

    const next = connection.exec('paged')
    await new Promise(resolve => setTimeout(resolve, 25))
    socket.emit('data', Buffer.from('second\r\n/ # '))
    expect(await next).to.equal('second\n')
  })

  it('advances past split pagination markers once per page', async () => {
    const response = connection.exec('paged', { shellPrompt: 'router> ' })
    for (const chunk of ['page one\r\n--Mo', 're--\r\n', 'page two\r\n--', 'More--\r\n', 'page three\r\nrouter> '])
      socket.emit('data', Buffer.from(chunk))

    expect(await response).to.equal('page one\npage two\npage three\n')
    expect(writes.map(chunk => chunk.toString())).to.deep.equal(['paged\n', ' ', ' '])
  })

  it('settles pending operations when the socket closes with response timeouts disabled', async () => {
    const response = connection.write('command', { waitFor: '[missing]', sendTimeout: 0 }).catch(error => error)
    const command = connection.exec('command', { shellPrompt: '[absent]', execTimeout: 0 }).catch(error => error)
    const next = connection.nextData()
    socket.destroy()
    expect((await response).message).to.equal('waitFor pattern not received')
    expect((await command).message).to.equal('Socket closes')
    expect(await next).to.equal(null)
  })
})

describe('connection errors', () => {
  let connection: Telnet
  let port: number

  beforeEach(async () => {
    connection = new Telnet()
    const server = createServer().listen(0, '127.0.0.1')
    await once(server, 'listening')
    port = (server.address() as AddressInfo).port
    await new Promise<void>(resolve => server.close(() => resolve()))
  })

  it('reports connection errors through the connect callback', async () => {
    const error = await new Promise<NodeJS.ErrnoException>(resolve => {
      connection.connect({ port }, resolve)
    })
    expect(error.code).to.equal('ECONNREFUSED')
  })

  it('reports connection errors when the caller uses only the error event', async () => {
    const failed = once(connection, 'error')
    connection.connect({ port })
    const [error] = await failed
    expect(error.code).to.equal('ECONNREFUSED')
  })
})
