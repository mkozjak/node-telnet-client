import { expect } from 'chai'
import { once } from 'events'
import { AddressInfo, createServer } from 'net'
import { Telnet } from '../src'

describe('stress', () => {
  it('returns exactly the buffered prefix when a response exceeds its limit', async () => {
    const maxBufferLength = 2 * 1024 * 1024
    const response = Buffer.alloc(maxBufferLength + 1, 'a')
    const server = createServer(socket => {
      socket.write('/ # ')
      socket.once('data', () => socket.write(response))
    }).listen(0, '127.0.0.1')
    const connection = new Telnet()

    try {
      await once(server, 'listening')
      await connection.connect({ port: (server.address() as AddressInfo).port, maxBufferLength })
      expect(await connection.exec('tailme')).to.equal(response.toString('ascii', 0, maxBufferLength))
    }
    finally {
      await connection.destroy()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })
})
