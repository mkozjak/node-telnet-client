import { expect } from 'chai'
import { once } from 'events'
import { AddressInfo, createServer, Socket } from 'net'
import { ConnectOptions, Telnet } from '../src'
// @ts-ignore
import telnet_server from 'telnet'

let server: any

describe('encoding', () => {
  before(done => {
    server = telnet_server.createServer((c: any) => {
      c.on('data', () => {
        c.write(Buffer.from('Fahrvergnügen\r\n', 'utf8'))
      })
    })

    server.listen(2323, done)
  })

  after(done => server.close(done))

  it('utf8', done => {
    const connection = new Telnet()
    const params: ConnectOptions = {
      host: '127.0.0.1',
      port: 2323,
      shellPrompt: null,
      timeout: 1500,
      encoding: 'utf8'
    }

    connection.connect(params).then(() => {
      connection.send('foo', (_err, resp) => {
        connection.end().finally()

        expect(resp).to.equal('Fahrvergnügen\r\n')
        done()
      }).finally()
    })
  })

  it('latin1', done => {
    const connection = new Telnet()
    const params: ConnectOptions = {
      host: '127.0.0.1',
      port: 2323,
      shellPrompt: null,
      timeout: 1500,
      encoding: 'latin1',
      newlineReplace: '\n'
    }

    connection.connect(params).then(() => {
      connection.send('foo', (_err, resp) => {
        connection.end().finally()

        expect(resp).to.equal('Fahrvergn\u00C3\u00BCgen\n')
        done()
      }).finally()
    })
  })
})

describe('split UTF-8 characters', () => {
  for (const method of ['exec', 'send'] as const) {
    it(`preserves a character split across chunks during ${method}`, async () => {
      const connection = new Telnet()
      const character = Buffer.from('ü')
      let peer: Socket
      const server = createServer(socket => {
        peer = socket
        if (method === 'exec') socket.write('# ')
        socket.once('data', () => socket.write(character.subarray(0, 1)))
      })

      server.listen(0, '127.0.0.1')
      await once(server, 'listening')

      try {
        await connection.connect({
          port: (server.address() as AddressInfo).port,
          encoding: 'utf8',
          echoLines: 0,
          shellPrompt: method === 'exec' ? /# $/ : null,
          newlineReplace: '\n'
        })

        connection.getSocket().once('data', () => {
          peer.write(Buffer.concat([character.subarray(1), Buffer.from(method === 'exec' ? '# ' : '\r\n')]))
        })

        if (method === 'exec') {
          expect(await connection.exec('test')).to.equal('ü')
        }
        else {
          expect(await connection.send('test', { waitFor: /\n$/ })).to.equal('ü\n')
          expect(await connection.nextData()).to.equal('ü\n')
        }
      }
      finally {
        await connection.destroy()
        await new Promise<void>(resolve => server.close(() => resolve()))
      }
    })
  }
})
