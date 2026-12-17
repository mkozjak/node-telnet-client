import { expect } from 'chai'
import { Telnet } from '../src'
import { once } from 'events'
import { AddressInfo, createServer, Server } from 'net'

let connection: Telnet
let server: Server
let callbackCount: number

describe('generic', () => {
  before(done => {
    connection = new Telnet()
    callbackCount = 0
    server = createServer(() => callbackCount++)
    server.listen(0, '127.0.0.1', done)
  })

  after(done => server.close(done))

  it('connect', async () => {
    const { address, port } = server.address() as AddressInfo

    try {
      await Promise.all([
        once(server, 'connection'),
        once(connection, 'connect'),
        connection.connect({ host: address, port, negotiationMandatory: false })
      ])
      expect(callbackCount).to.equal(1, 'Client did connect')
    }
    finally {
      await connection.end()
    }
  })
})
