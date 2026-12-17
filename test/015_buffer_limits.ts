import { expect } from 'chai'
import { Duplex } from 'stream'
import { Telnet } from '../src'

describe('incoming data limits', () => {
  let connection: Telnet
  let socket: Duplex

  beforeEach(() => {
    connection = new Telnet()
    socket = Object.assign(new Duplex({
      read(): void {},
      write(_chunk, _encoding, callback): void { callback() }
    }), { setTimeout(): void {} })
  })

  afterEach(() => { socket.destroy() })

  it('rejects an oversized write response and removes its data listener', async () => {
    await connection.connect({ extSock: socket, maxBufferLength: 8 })
    const listeners = socket.listenerCount('data')
    const response = connection.write('command', { waitFor: 'done' })

    socket.emit('data', Buffer.from('12345'))
    socket.emit('data', Buffer.from('done'))

    const error = await response.catch(error => error)
    expect(error.message).to.equal('response buffer limit exceeded')
    expect(socket.listenerCount('data')).to.equal(listeners)
  })

  it('reports a full nextData queue and resumes after the overflow is read', async () => {
    await connection.connect({ extSock: socket, negotiationMandatory: false, maxBufferLength: 8 })
    socket.emit('data', Buffer.from('one\n'))
    socket.emit('data', Buffer.from('two\n'))
    socket.emit('data', Buffer.from('three\n'))

    expect(await connection.nextData()).to.equal('one\n')
    expect(await connection.nextData()).to.equal('two\n')
    const error = await connection.nextData().catch(error => error)
    expect(error.message).to.equal('nextData buffer limit exceeded')

    const next = connection.nextData()
    socket.emit('data', Buffer.from('four\n'))
    expect(await next).to.equal('four\n')
  })

  it('strips multiple escape sequences from the same response', async () => {
    await connection.connect({ extSock: socket, stripControls: true })
    const response = connection.write('command', { waitFor: 'done' })
    socket.emit('data', Buffer.from('\x1b[31mdone\x1b[0m'))
    expect(await response).to.equal('done')
  })

  it('accepts a response exactly at the buffer limit across multiple chunks', async () => {
    await connection.connect({ extSock: socket, maxBufferLength: 8 })
    const listeners = socket.listenerCount('data')
    const response = connection.write('command', { waitFor: 'done' })

    socket.emit('data', Buffer.from('1234do'))
    socket.emit('data', Buffer.from('ne'))

    expect(await response).to.equal('1234done')
    expect(socket.listenerCount('data')).to.equal(listeners)
  })

  it('rejects a waiting nextData read on overflow and accepts the next chunk', async () => {
    await connection.connect({ extSock: socket, negotiationMandatory: false, maxBufferLength: 4 })
    const pending = connection.nextData()
    socket.emit('data', Buffer.from('12345'))

    const error = await pending.catch(error => error)
    expect(error.message).to.equal('nextData buffer limit exceeded')

    socket.emit('data', Buffer.from('1234'))
    expect(await connection.nextData()).to.equal('1234')
  })
})
