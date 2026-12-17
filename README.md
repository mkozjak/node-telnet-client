[![GitHub license](https://img.shields.io/badge/License-LGPL%20v3-blue.svg)](https://github.com/mkozjak/node-telnet-client/blob/master/LICENSE)
[![Tests](https://github.com/mkozjak/node-telnet-client/actions/workflows/test.yml/badge.svg)](https://github.com/mkozjak/node-telnet-client/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/dm/telnet-client.svg?maxAge=2592000)](https://www.npmjs.com/package/telnet-client)
[![Donate Bitcoin/Altcoins](https://img.shields.io/badge/donate-coins-blue.svg)](https://www.mariokozjak.com/donate)
[![npm version](https://img.shields.io/npm/v/telnet-client.svg?style=flat)](https://www.npmjs.com/package/telnet-client)

# node-telnet-client

A simple telnet client for Node.js

## Installation

Locally in your project or globally:

```bash
npm install telnet-client
npm install -g telnet-client
```

## Quick start

### Async/Await (Node.js >= 7.6.0)

_Note: As of version 2.0.0 of this API, native ES6 promises are returned, not Bluebird promises._

```js
'use strict'

const { Telnet } = require('telnet-client');

(async function () {
  const connection = new Telnet()

  // these parameters are just examples and most probably won't work for your use-case.
  const params = {
    host: '127.0.0.1',
    port: 23,
    shellPrompt: '/ # ', // or negotiationMandatory: false
    timeout: 1500
  }

  try {
    await connection.connect(params)
  } catch (error) {
    // handle the throw (timeout)
  }

  const res = await connection.exec('uptime')
  console.log('async result:', res)
})()
```

### Callback-style

```js
const { Telnet } = require('telnet-client')
const connection = new Telnet()

// these parameters are just examples and most probably won't work for your use-case.
const params = {
  host: '127.0.0.1',
  port: 23,
  shellPrompt: '/ # ', // or negotiationMandatory: false
  timeout: 1500
}

connection.on('ready', prompt => {
  connection.exec(cmd, (err, response) => {
    console.log(response)
  })
})

connection.on('timeout', () => {
  console.log('socket timeout!')
  connection.end()
})

connection.on('close', () => {
  console.log('connection closed')
})

connection.connect(params, error => {
  if (error) console.error(error.message)
})
```

### Promises

_Note: As of version 2.0.0 of this API, native ES6 promises are returned, not Bluebird promises._

```js
const { Telnet } = require('telnet-client')
const connection = new Telnet()

// these parameters are just examples and most probably won't work for your use-case.
const params = {
  host: '127.0.0.1',
  port: 23,
  shellPrompt: '/ # ', // or negotiationMandatory: false
  timeout: 1500
}

connection.connect(params)
  .then(() => connection.exec(cmd))
  .then(res => {
    console.log('promises result:', res)
  })
  .catch(error => {
    console.error(error.message)
  })
```

### Generators

```js
const co = require('co')
const toBluebird = require("to-bluebird")
const { Telnet } = require('telnet-client')
const connection = new Telnet()

// these parameters are just examples and most probably won't work for your use-case.
const params = {
  host: '127.0.0.1',
  port: 23,
  shellPrompt: '/ # ', // or negotiationMandatory: false
  timeout: 1500,
  // removeEcho: 4
}

// using 'co'
co(function*() {
  try {
    yield connection.connect(params)
  } catch (error) {
    // handle the throw (timeout)
  }

  const res = yield connection.exec(cmd)
  console.log('coroutine result:', res)
})

// using Promise
bluebird.coroutine(function*() {
  try {
    yield toBluebird(connection.connect(params))
  } catch (error) {
    console.error(error.message)
    return
  }

  let res = yield toBluebird(connection.exec(cmd))
  console.log('coroutine result:', res)
})()
```

### Async/Await

```js
'use strict'

const { Telnet } = require('telnet-client')

process.on('unhandledRejection', error => {
  throw error
})

async function run() {
  let connection = new Telnet()

  // these parameters are just examples and most probably won't work for your use-case.
  let params = {
    host: '127.0.0.1',
    port: 23,
    shellPrompt: '/ # ', // or negotiationMandatory: false
    timeout: 1500
  }

  try {
    await connection.connect(params)
  } catch (error) {
    // handle the throw (timeout)
  }

  let res = await connection.exec(cmd)
  console.log('async result:', res)
}

run()
```

## Problems?

**Please do not directly email any node-telnet-client committers with questions or problems.**  A community is best served when discussions are held in public.

If you have a problem, please search the [issues](https://github.com/mkozjak/node-telnet-client/issues) to see if there's existing reports to the issue you're facing and if there's any known solutions.

I also offer professional (paid) support and services, so make sure to [contact me](mailto:mario.kozjak@elpheria.com?subject=Professional%20Support) for more info.

## API

```js
const { Telnet } = require('telnet-client')
const connection = new Telnet()
```

### connection.connect(options, [callback]) -> Promise

Creates a new TCP connection to the specified host, where 'options' is an object
which can include following properties:

* `host`: Host the client should connect to. Defaults to '127.0.0.1'.
* `port`: Port the client should connect to. Defaults to '23'.
* `localAddress`: Local interface to bind for network connections. Defaults to an empty string. More information can be found [here](https://nodejs.org/api/net.html#net_socket_localaddress).
* `socketConnectOptions`: Allows to pass an object, which can contain every property from Node's SocketConnectOpts. Defaults to an empty object. Properties defined inside this object will overwrite any of the three above properties. More information can be found [here](https://nodejs.org/dist/latest-v12.x/docs/api/net.html#net_socket_connect_options_connectlistener).
* `timeout`: Socket inactivity timeout in milliseconds. Defaults to 2000. Set it to 0 to disable the socket timeout.
* `shellPrompt`: Shell prompt that the host is using. Can be a string or an instance of RegExp. Defaults to regex `/(?:\/ )?#\s/`. Use `negotiationMandatory: false` if you don't need this.<br><br>Set `shellPrompt` to `null` if you wish to use the `send(…)` or `write(…)` methods, ignoring the returned values, and instead relying on `nextData()` or `on('data'…` for feedback.
* `loginPrompt`: Username/login prompt that the host is using. Can be a string or an instance of RegExp. Defaults to regex `/login[: ]*$/i`.
* `passwordPrompt`: Password/login prompt that the host is using. Can be a string or an instance of RegExp. Defaults to regex `/Password: /i`.
* `failedLoginMatch`: String or regex to match if your host provides login failure messages. Defaults to undefined.
* `initialCtrlC`: Flag used to determine if an initial 0x03 (CTRL+C) should be sent when connected to server.
* `initialLFCR`: Flag used to determine if an initial '\r\n' (CR+LF) should be sent when connected to server.
* `username`: Username used to login. Defaults to 'root'.
* `password`: Password used to login. Defaults to 'guest'.
* `sock`: Duplex stream which can be used for connection hopping/reusing.
* `irs`: Input record separator. A separator used to distinguish between lines of the response. Defaults to '\r\n'.
* `ors`: Output record separator. A separator used to execute commands (break lines on input). Defaults to '\n'.
* `echoLines`: The number of lines used to cut off the response. Defaults to 1. With a value of 0, no lines are cut off.
* `stripShellPrompt`: Whether shell prompt should be excluded from the results. Defaults to true.
* `pageSeparator`: The pattern used (and removed from final output) for breaking the number of lines on output. Defaults to '---- More'.
* `negotiationMandatory`: Defaults to `true`. With `false`, `connect()` resolves as soon as the TCP connection opens. The client can still handle Telnet negotiation and emit `ready` if it finds the configured shell prompt.
* `execTimeout`: Time to wait for an `exec()` response, in milliseconds. Defaults to 2000. Set it to 0 to disable the response timer.
* `sendTimeout`: Time to collect a `send()` or `write()` response, in milliseconds. Defaults to 2000. Set it to 0 to resolve on the first response chunk or to wait for the configured `waitFor` pattern.
* `maxBufferLength`: Maximum buffered response length in UTF-16 code units. Defaults to 1,048,576.
* `terminalWidth`, `terminalHeight`: When both are integers from 1 to 65535, the client can advertise its dimensions via Telnet NAWS.
* `terminalType`: An ASCII terminal name to advertise if the server requests it, such as `'VT100'`. Screen rendering requires a terminal emulator that understands the server's control sequences. TN3270 sessions require a TN3270 client.
* `environment`: An object containing the names and string values the current connection may disclose to the server through Telnet NEW-ENVIRON. The client declines the option by default and never reads variables from `process.env` automatically. Supply the object in each `connect()` call that needs it.
* `newlineReplace`: If provided, incoming line breaks will be normalized to the provided character/string of characters.
* `escapeHandler`: An optional function that receives escape sequences (either `'0x1B'` and the next non-`[` character, or `'0x1B['` followed by every subsequent character up to and including the first ASCII letter) from the host. The function can either return `null`, which means to take no action, or a string value to be sent to the host as a response.
* `stripControls`: If set to `true`, escape sequences and control characters (except for `\t`, `\n`, and `\r`) will be stripped from incoming data. `escapeHandler` is not affected.
* `maxEndWait`: The maximum time, in milliseconds, to wait for a callback from `socket.end(…)` after calling `end()`. Defaults to 250 milliseconds.
* `encoding`: _(Experimental)_ The telnet protocol is designed mainly for 7-bit ASCII characters, and a default encoding used is `'ascii'`. You can attempt to use other encodings, however, such as `'utf8'` and `'latin1'`. Since the character values 0xF0-0xFF are used for telnet commands, not all characters for many encodings can be properly conveyed. `'utf8'` can work, however, for the roughly 64K characters in Unicode Basic Multilingual Plane (BMP).

* `disableLogon`: If set to `true`, the library will not try to login into to the host automatically. This is set to `false` by default. 

* `debug`: Logs connection lifecycle events to stderr. Defaults to `false`.

Prompt options and `waitFor` match string values literally. Pass a `RegExp` for pattern matching.

When a shell prompt is required, `connect()` resolves after the prompt matches and rejects if the socket closes first. With `negotiationMandatory: false` or `shellPrompt: null`, await `connect()` to start sending data as soon as TCP connects. The optional error-first callback receives the same result as the promise. Event-only callers can register an `error` listener before calling `connect()`.

For a service that sends data without a shell prompt, set `shellPrompt: null`, subscribe to `data` before connecting, and use `send()` or `write()` when you need to send input. The `ready` event requires a matching prompt.

For automatic login with nonstandard prompts, use JavaScript regex literals such as `/login:\s*$/i` and `/Password:\s*$/i`. For a custom login exchange, set `disableLogon: true`, connect with `negotiationMandatory: false`, and match the service's prompts with `waitFor` or read them with `nextData()`.

Use a separate `Telnet` instance for each simultaneous connection. Each instance holds its own socket, prompt configuration, and response buffers.

#### Matching a colored shell prompt

If the server includes ANSI color codes in its prompt, include those codes in
the `shellPrompt` regular expression. For example, if the server sends
`[\x1b[33muser@host\x1b[0m]$ ` with `\x1b` representing the ESC
character, use these connection options:

```js
{
  shellPrompt: /\[\x1b\[33muser@host\x1b\[0m\]\$ /,
  stripControls: false
}
```

`\x1b[33m` sets the text color to yellow and `\x1b[0m` resets the
formatting. Use the codes and spacing sent by your server. Keep `stripControls`
disabled so the escape sequences are available when the client matches the prompt.

### connection.exec(data, [options], [callback]) -> Promise

Sends a string or Buffer, appends the output record separator (`ors`), and waits for the shell prompt. If the device requires CR+LF for Enter, set `ors: '\r\n'`. For an interactive confirmation, use `send()` with a `waitFor` pattern for each prompt.

If output arrives but `exec()` times out, check the prompt the device prints after that command. Set a per-call `shellPrompt` if it differs from the login prompt. For services that omit a shell prompt, use `send()` with a response marker or subscribe to `data`.

The optional callback parameter will be executed with an error and response when the command is finally written out and the response data has been received.

If there was no error when executing the command, 'error' as the first argument to the callback will be undefined.

Command result will be passed as the second argument to the callback.

__*** Important notice/API change from 0.3.0 ***__
The callback argument is now called with a signature of (error, [response])

Options:

* `shellPrompt`: Shell prompt that the host is using. Can be a string or an instance of RegExp. Defaults to regex `/(?:\/ )?#\s/`.
* `loginPrompt`: Username/login prompt that the host is using. Can be a string or an instance of RegExp. Defaults to regex `/login[: ]*$/i`.
* `failedLoginMatch`: String or regex to match if your host provides login failure messages. Defaults to undefined.
* `execTimeout` (alias `timeout`): Overrides the response timeout for this call. Set it to 0 to wait without a response timer.
* `maxBufferLength`: Maximum buffered response length in UTF-16 code units. Defaults to 1,048,576. If the response exceeds this limit, `exec()` returns the buffered prefix.
* `irs`: Input record separator. A separator used to distinguish between lines of the response. Defaults to `'\r\n'`.
* `ors`: Output record separator. A separator used to execute commands (break lines on input). Defaults to `'\n'`.
* `echoLines`: The number of lines used to cut off the response. Defaults to 1. With a value of 0, no lines are cut off.

### connection.send(data, [options], [callback]) -> Promise

Sends a string or Buffer and appends the output record separator (`ors`). Use `exec()` for commands that require automatic handling of the configured `pageSeparator`.

For long responses with a known end marker, set `waitFor` to that marker and choose a `sendTimeout` and `maxBufferLength` that allow the full response to arrive.

For an interactive command, await `send(command, { waitFor: firstPrompt })` before sending the first reply. Use the same pattern for each subsequent reply. Use `send('')` to send just the configured separator.

Options:

* `ors`: Output record separator. A separator used to execute commands (break lines on input). Defaults to '\n'.
* `waitFor`: Resolves as soon as the given literal string or RegExp matches the response. If the timeout expires or the socket closes before the match, the promise rejects.
* `sendTimeout` (alias `timeout`): Overrides the connection’s `sendTimeout` in milliseconds. Without a `waitFor` pattern, the method returns received data when this timer expires or the socket closes. It rejects if no response arrived.
* `maxBufferLength`: Maximum buffered response length in UTF-16 code units. Defaults to 1,048,576. If the response exceeds this limit, `send()` and `write()` reject.

### connection.write(data, [options], [callback]) -> Promise

Same as `send(…)`, but `data` is sent without appending an output record separator.

### connection.nextData() -> Promise

Waits for and returns the next available data from the host, as a string value, either one line at a time, or the last-sent incomplete line. After buffered data has been read and the session has ended, `nextData()` resolves to `null`. If unread data exceeds `maxBufferLength`, the queue discards new data until `nextData()` drains the queued data and reports the overflow by rejecting.

### connection.shell(callback) -> Promise

Starts an interactive shell session. Returns a duplex stream which can be used to read and write data.

### connection.setTerminalSize(width, height)

Sets the terminal width and height to integers between 1 and 65535. The client sends the new dimensions immediately if the server has negotiated the Telnet Negotiate About Window Size (NAWS) option. To make dimensions available during initial negotiation, call this method before connecting or pass `terminalWidth` and `terminalHeight` to `connect()`.

### connection.getSocket() -> net.Socket

Returns a duplex stream that can be used for connection hopping. See 'sock' option.

### connection.end() -> Promise

Half-closes the socket. i.e., it sends a FIN packet. It is possible the server will still send some data.

### connection.destroy() -> Promise

Ensures that no more I/O activity happens on this socket. Only necessary in case of errors (parse error or so).

### Event: 'connect'

Emitted when a socket connection is successfully established.

### Event: 'ready'

Emitted when a socket connection is successfully established and the client is successfully connected to the specified remote host.
A value of prompt is passed as the first argument to the callback.

### Event: 'writedone'

Emitted when a write operation for given data is sent to the socket.

### Event: 'data'

This is a forwarded 'data' event from core 'net' library. A `<buffer>` is received when this event is triggered.

### Event: 'timeout'

Emitted if the socket times out from inactivity. This is only to notify that the socket has been idle.
The user must manually close the connection.

### Event: 'failedlogin'

Emitted when the failedLoginMatch pattern is provided and a match is found from the host. The 'destroy()' method is called directly following this event.

### Event: 'error'

Emitted when an error occurs. The 'close' event will be called directly following this event.

### Event: 'end'

Emitted when the input ends or the socket closes.

### Event: 'close'

Emitted once the socket is fully closed.

## Professional support

I offer professional support for node-telnet-client and beyond. I have many years of expertise on building robust, scalable Node.js applications and can help you overcome issues and challenges preventing you to ship your great products. I also excel in software architecture and implementation, being able to provide you with development, planning, consulting, training and customization services. Feel free to [contact me](mailto:mario.kozjak@elpheria.com?subject=Professional%20Support) so we can discuss how to help you finish your products!

## Sponsors

Become a sponsor and get your logo on project's README on GitHub with a link to your site. Feel free to [contact me](mailto:mario.kozjak@elpheria.com?subject=Sponsors) for the arrangement!

## Donate

If you love this project, consider [donating](https://paypal.me/kozjak)!

## License

This library is licensed under LGPLv3. Please see [LICENSE](LICENSE) for licensing details.
