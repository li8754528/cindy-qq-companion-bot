var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/ws/lib/constants.js
var require_constants = __commonJS({
  "node_modules/ws/lib/constants.js"(exports2, module2) {
    "use strict";
    var BINARY_TYPES = ["nodebuffer", "arraybuffer", "fragments"];
    var hasBlob = typeof Blob !== "undefined";
    if (hasBlob) BINARY_TYPES.push("blob");
    module2.exports = {
      BINARY_TYPES,
      CLOSE_TIMEOUT: 3e4,
      EMPTY_BUFFER: Buffer.alloc(0),
      GUID: "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
      hasBlob,
      kForOnEventAttribute: Symbol("kIsForOnEventAttribute"),
      kListener: Symbol("kListener"),
      kStatusCode: Symbol("status-code"),
      kWebSocket: Symbol("websocket"),
      NOOP: () => {
      }
    };
  }
});

// node_modules/ws/lib/buffer-util.js
var require_buffer_util = __commonJS({
  "node_modules/ws/lib/buffer-util.js"(exports2, module2) {
    "use strict";
    var { EMPTY_BUFFER } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    function concat(list, totalLength) {
      if (list.length === 0) return EMPTY_BUFFER;
      if (list.length === 1) return list[0];
      const target = Buffer.allocUnsafe(totalLength);
      let offset = 0;
      for (let i = 0; i < list.length; i++) {
        const buf = list[i];
        target.set(buf, offset);
        offset += buf.length;
      }
      if (offset < totalLength) {
        return new FastBuffer(target.buffer, target.byteOffset, offset);
      }
      return target;
    }
    function _mask(source, mask, output2, offset, length) {
      for (let i = 0; i < length; i++) {
        output2[offset + i] = source[i] ^ mask[i & 3];
      }
    }
    function _unmask(buffer, mask) {
      for (let i = 0; i < buffer.length; i++) {
        buffer[i] ^= mask[i & 3];
      }
    }
    function toArrayBuffer(buf) {
      if (buf.length === buf.buffer.byteLength) {
        return buf.buffer;
      }
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
    }
    function toBuffer(data) {
      toBuffer.readOnly = true;
      if (Buffer.isBuffer(data)) return data;
      let buf;
      if (data instanceof ArrayBuffer) {
        buf = new FastBuffer(data);
      } else if (ArrayBuffer.isView(data)) {
        buf = new FastBuffer(data.buffer, data.byteOffset, data.byteLength);
      } else {
        buf = Buffer.from(data);
        toBuffer.readOnly = false;
      }
      return buf;
    }
    module2.exports = {
      concat,
      mask: _mask,
      toArrayBuffer,
      toBuffer,
      unmask: _unmask
    };
    if (!process.env.WS_NO_BUFFER_UTIL) {
      try {
        const bufferUtil = require("bufferutil");
        module2.exports.mask = function(source, mask, output2, offset, length) {
          if (length < 48) _mask(source, mask, output2, offset, length);
          else bufferUtil.mask(source, mask, output2, offset, length);
        };
        module2.exports.unmask = function(buffer, mask) {
          if (buffer.length < 32) _unmask(buffer, mask);
          else bufferUtil.unmask(buffer, mask);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/limiter.js
var require_limiter = __commonJS({
  "node_modules/ws/lib/limiter.js"(exports2, module2) {
    "use strict";
    var kDone = Symbol("kDone");
    var kRun = Symbol("kRun");
    var Limiter = class {
      /**
       * Creates a new `Limiter`.
       *
       * @param {Number} [concurrency=Infinity] The maximum number of jobs allowed
       *     to run concurrently
       */
      constructor(concurrency) {
        this[kDone] = () => {
          this.pending--;
          this[kRun]();
        };
        this.concurrency = concurrency || Infinity;
        this.jobs = [];
        this.pending = 0;
      }
      /**
       * Adds a job to the queue.
       *
       * @param {Function} job The job to run
       * @public
       */
      add(job) {
        this.jobs.push(job);
        this[kRun]();
      }
      /**
       * Removes a job from the queue and runs it if possible.
       *
       * @private
       */
      [kRun]() {
        if (this.pending === this.concurrency) return;
        if (this.jobs.length) {
          const job = this.jobs.shift();
          this.pending++;
          job(this[kDone]);
        }
      }
    };
    module2.exports = Limiter;
  }
});

// node_modules/ws/lib/permessage-deflate.js
var require_permessage_deflate = __commonJS({
  "node_modules/ws/lib/permessage-deflate.js"(exports2, module2) {
    "use strict";
    var zlib2 = require("zlib");
    var bufferUtil = require_buffer_util();
    var Limiter = require_limiter();
    var { kStatusCode } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    var TRAILER = Buffer.from([0, 0, 255, 255]);
    var kPerMessageDeflate = Symbol("permessage-deflate");
    var kTotalLength = Symbol("total-length");
    var kCallback = Symbol("callback");
    var kBuffers = Symbol("buffers");
    var kError = Symbol("error");
    var zlibLimiter;
    var PerMessageDeflate2 = class {
      /**
       * Creates a PerMessageDeflate instance.
       *
       * @param {Object} [options] Configuration options
       * @param {(Boolean|Number)} [options.clientMaxWindowBits] Advertise support
       *     for, or request, a custom client window size
       * @param {Boolean} [options.clientNoContextTakeover=false] Advertise/
       *     acknowledge disabling of client context takeover
       * @param {Number} [options.concurrencyLimit=10] The number of concurrent
       *     calls to zlib
       * @param {Boolean} [options.isServer=false] Create the instance in either
       *     server or client mode
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {(Boolean|Number)} [options.serverMaxWindowBits] Request/confirm the
       *     use of a custom server window size
       * @param {Boolean} [options.serverNoContextTakeover=false] Request/accept
       *     disabling of server context takeover
       * @param {Number} [options.threshold=1024] Size (in bytes) below which
       *     messages should not be compressed if context takeover is disabled
       * @param {Object} [options.zlibDeflateOptions] Options to pass to zlib on
       *     deflate
       * @param {Object} [options.zlibInflateOptions] Options to pass to zlib on
       *     inflate
       */
      constructor(options) {
        this._options = options || {};
        this._threshold = this._options.threshold !== void 0 ? this._options.threshold : 1024;
        this._maxPayload = this._options.maxPayload | 0;
        this._isServer = !!this._options.isServer;
        this._deflate = null;
        this._inflate = null;
        this.params = null;
        if (!zlibLimiter) {
          const concurrency = this._options.concurrencyLimit !== void 0 ? this._options.concurrencyLimit : 10;
          zlibLimiter = new Limiter(concurrency);
        }
      }
      /**
       * @type {String}
       */
      static get extensionName() {
        return "permessage-deflate";
      }
      /**
       * Create an extension negotiation offer.
       *
       * @return {Object} Extension parameters
       * @public
       */
      offer() {
        const params = {};
        if (this._options.serverNoContextTakeover) {
          params.server_no_context_takeover = true;
        }
        if (this._options.clientNoContextTakeover) {
          params.client_no_context_takeover = true;
        }
        if (this._options.serverMaxWindowBits) {
          params.server_max_window_bits = this._options.serverMaxWindowBits;
        }
        if (this._options.clientMaxWindowBits) {
          params.client_max_window_bits = this._options.clientMaxWindowBits;
        } else if (this._options.clientMaxWindowBits == null) {
          params.client_max_window_bits = true;
        }
        return params;
      }
      /**
       * Accept an extension negotiation offer/response.
       *
       * @param {Array} configurations The extension negotiation offers/reponse
       * @return {Object} Accepted configuration
       * @public
       */
      accept(configurations) {
        configurations = this.normalizeParams(configurations);
        this.params = this._isServer ? this.acceptAsServer(configurations) : this.acceptAsClient(configurations);
        return this.params;
      }
      /**
       * Releases all resources used by the extension.
       *
       * @public
       */
      cleanup() {
        if (this._inflate) {
          this._inflate.close();
          this._inflate = null;
        }
        if (this._deflate) {
          const callback = this._deflate[kCallback];
          this._deflate.close();
          this._deflate = null;
          if (callback) {
            callback(
              new Error(
                "The deflate stream was closed while data was being processed"
              )
            );
          }
        }
      }
      /**
       *  Accept an extension negotiation offer.
       *
       * @param {Array} offers The extension negotiation offers
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsServer(offers) {
        const opts = this._options;
        const accepted = offers.find((params) => {
          if (opts.serverNoContextTakeover === false && params.server_no_context_takeover || params.server_max_window_bits && (opts.serverMaxWindowBits === false || typeof opts.serverMaxWindowBits === "number" && opts.serverMaxWindowBits > params.server_max_window_bits) || typeof opts.clientMaxWindowBits === "number" && (typeof params.client_max_window_bits === "number" ? opts.clientMaxWindowBits > params.client_max_window_bits : !params.client_max_window_bits)) {
            return false;
          }
          return true;
        });
        if (!accepted) {
          throw new Error("None of the extension offers can be accepted");
        }
        if (opts.serverNoContextTakeover) {
          accepted.server_no_context_takeover = true;
        }
        if (opts.clientNoContextTakeover) {
          accepted.client_no_context_takeover = true;
        }
        if (typeof opts.serverMaxWindowBits === "number") {
          accepted.server_max_window_bits = opts.serverMaxWindowBits;
        }
        if (typeof opts.clientMaxWindowBits === "number") {
          accepted.client_max_window_bits = opts.clientMaxWindowBits;
        } else if (accepted.client_max_window_bits === true || opts.clientMaxWindowBits === false) {
          delete accepted.client_max_window_bits;
        }
        return accepted;
      }
      /**
       * Accept the extension negotiation response.
       *
       * @param {Array} response The extension negotiation response
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsClient(response) {
        const params = response[0];
        if (this._options.clientNoContextTakeover === false && params.client_no_context_takeover) {
          throw new Error('Unexpected parameter "client_no_context_takeover"');
        }
        if (!params.client_max_window_bits) {
          if (typeof this._options.clientMaxWindowBits === "number") {
            params.client_max_window_bits = this._options.clientMaxWindowBits;
          }
        } else if (this._options.clientMaxWindowBits === false || typeof this._options.clientMaxWindowBits === "number" && params.client_max_window_bits > this._options.clientMaxWindowBits) {
          throw new Error(
            'Unexpected or invalid parameter "client_max_window_bits"'
          );
        }
        return params;
      }
      /**
       * Normalize parameters.
       *
       * @param {Array} configurations The extension negotiation offers/reponse
       * @return {Array} The offers/response with normalized parameters
       * @private
       */
      normalizeParams(configurations) {
        configurations.forEach((params) => {
          Object.keys(params).forEach((key) => {
            let value = params[key];
            if (value.length > 1) {
              throw new Error(`Parameter "${key}" must have only a single value`);
            }
            value = value[0];
            if (key === "client_max_window_bits") {
              if (value !== true) {
                const num = +value;
                if (!Number.isInteger(num) || num < 8 || num > 15) {
                  throw new TypeError(
                    `Invalid value for parameter "${key}": ${value}`
                  );
                }
                value = num;
              } else if (!this._isServer) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else if (key === "server_max_window_bits") {
              const num = +value;
              if (!Number.isInteger(num) || num < 8 || num > 15) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
              value = num;
            } else if (key === "client_no_context_takeover" || key === "server_no_context_takeover") {
              if (value !== true) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else {
              throw new Error(`Unknown parameter "${key}"`);
            }
            params[key] = value;
          });
        });
        return configurations;
      }
      /**
       * Decompress data. Concurrency limited.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      decompress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._decompress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Compress data. Concurrency limited.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      compress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._compress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Decompress data.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _decompress(data, fin, callback) {
        const endpoint = this._isServer ? "client" : "server";
        if (!this._inflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib2.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._inflate = zlib2.createInflateRaw({
            ...this._options.zlibInflateOptions,
            windowBits
          });
          this._inflate[kPerMessageDeflate] = this;
          this._inflate[kTotalLength] = 0;
          this._inflate[kBuffers] = [];
          this._inflate.on("error", inflateOnError);
          this._inflate.on("data", inflateOnData);
        }
        this._inflate[kCallback] = callback;
        this._inflate.write(data);
        if (fin) this._inflate.write(TRAILER);
        this._inflate.flush(() => {
          const err = this._inflate[kError];
          if (err) {
            this._inflate.close();
            this._inflate = null;
            callback(err);
            return;
          }
          const data2 = bufferUtil.concat(
            this._inflate[kBuffers],
            this._inflate[kTotalLength]
          );
          if (this._inflate._readableState.endEmitted) {
            this._inflate.close();
            this._inflate = null;
          } else {
            this._inflate[kTotalLength] = 0;
            this._inflate[kBuffers] = [];
            if (fin && this.params[`${endpoint}_no_context_takeover`]) {
              this._inflate.reset();
            }
          }
          callback(null, data2);
        });
      }
      /**
       * Compress data.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _compress(data, fin, callback) {
        const endpoint = this._isServer ? "server" : "client";
        if (!this._deflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib2.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._deflate = zlib2.createDeflateRaw({
            ...this._options.zlibDeflateOptions,
            windowBits
          });
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          this._deflate.on("data", deflateOnData);
        }
        this._deflate[kCallback] = callback;
        this._deflate.write(data);
        this._deflate.flush(zlib2.Z_SYNC_FLUSH, () => {
          if (!this._deflate) {
            return;
          }
          let data2 = bufferUtil.concat(
            this._deflate[kBuffers],
            this._deflate[kTotalLength]
          );
          if (fin) {
            data2 = new FastBuffer(data2.buffer, data2.byteOffset, data2.length - 4);
          }
          this._deflate[kCallback] = null;
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          if (fin && this.params[`${endpoint}_no_context_takeover`]) {
            this._deflate.reset();
          }
          callback(null, data2);
        });
      }
    };
    module2.exports = PerMessageDeflate2;
    function deflateOnData(chunk) {
      this[kBuffers].push(chunk);
      this[kTotalLength] += chunk.length;
    }
    function inflateOnData(chunk) {
      this[kTotalLength] += chunk.length;
      if (this[kPerMessageDeflate]._maxPayload < 1 || this[kTotalLength] <= this[kPerMessageDeflate]._maxPayload) {
        this[kBuffers].push(chunk);
        return;
      }
      this[kError] = new RangeError("Max payload size exceeded");
      this[kError].code = "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH";
      this[kError][kStatusCode] = 1009;
      this.removeListener("data", inflateOnData);
      this.reset();
    }
    function inflateOnError(err) {
      this[kPerMessageDeflate]._inflate = null;
      if (this[kError]) {
        this[kCallback](this[kError]);
        return;
      }
      err[kStatusCode] = 1007;
      this[kCallback](err);
    }
  }
});

// node_modules/ws/lib/validation.js
var require_validation = __commonJS({
  "node_modules/ws/lib/validation.js"(exports2, module2) {
    "use strict";
    var { isUtf8 } = require("buffer");
    var { hasBlob } = require_constants();
    var tokenChars = [
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 0 - 15
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 16 - 31
      0,
      1,
      0,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      1,
      1,
      0,
      1,
      1,
      0,
      // 32 - 47
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      // 48 - 63
      0,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 64 - 79
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      1,
      1,
      // 80 - 95
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 96 - 111
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      1,
      0,
      1,
      0
      // 112 - 127
    ];
    function isValidStatusCode(code) {
      return code >= 1e3 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006 || code >= 3e3 && code <= 4999;
    }
    function _isValidUTF8(buf) {
      const len = buf.length;
      let i = 0;
      while (i < len) {
        if ((buf[i] & 128) === 0) {
          i++;
        } else if ((buf[i] & 224) === 192) {
          if (i + 1 === len || (buf[i + 1] & 192) !== 128 || (buf[i] & 254) === 192) {
            return false;
          }
          i += 2;
        } else if ((buf[i] & 240) === 224) {
          if (i + 2 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || buf[i] === 224 && (buf[i + 1] & 224) === 128 || // Overlong
          buf[i] === 237 && (buf[i + 1] & 224) === 160) {
            return false;
          }
          i += 3;
        } else if ((buf[i] & 248) === 240) {
          if (i + 3 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || (buf[i + 3] & 192) !== 128 || buf[i] === 240 && (buf[i + 1] & 240) === 128 || // Overlong
          buf[i] === 244 && buf[i + 1] > 143 || buf[i] > 244) {
            return false;
          }
          i += 4;
        } else {
          return false;
        }
      }
      return true;
    }
    function isBlob(value) {
      return hasBlob && typeof value === "object" && typeof value.arrayBuffer === "function" && typeof value.type === "string" && typeof value.stream === "function" && (value[Symbol.toStringTag] === "Blob" || value[Symbol.toStringTag] === "File");
    }
    module2.exports = {
      isBlob,
      isValidStatusCode,
      isValidUTF8: _isValidUTF8,
      tokenChars
    };
    if (isUtf8) {
      module2.exports.isValidUTF8 = function(buf) {
        return buf.length < 24 ? _isValidUTF8(buf) : isUtf8(buf);
      };
    } else if (!process.env.WS_NO_UTF_8_VALIDATE) {
      try {
        const isValidUTF8 = require("utf-8-validate");
        module2.exports.isValidUTF8 = function(buf) {
          return buf.length < 32 ? _isValidUTF8(buf) : isValidUTF8(buf);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/receiver.js
var require_receiver = __commonJS({
  "node_modules/ws/lib/receiver.js"(exports2, module2) {
    "use strict";
    var { Writable } = require("stream");
    var PerMessageDeflate2 = require_permessage_deflate();
    var {
      BINARY_TYPES,
      EMPTY_BUFFER,
      kStatusCode,
      kWebSocket
    } = require_constants();
    var { concat, toArrayBuffer, unmask } = require_buffer_util();
    var { isValidStatusCode, isValidUTF8 } = require_validation();
    var FastBuffer = Buffer[Symbol.species];
    var GET_INFO = 0;
    var GET_PAYLOAD_LENGTH_16 = 1;
    var GET_PAYLOAD_LENGTH_64 = 2;
    var GET_MASK = 3;
    var GET_DATA = 4;
    var INFLATING = 5;
    var DEFER_EVENT = 6;
    var Receiver2 = class extends Writable {
      /**
       * Creates a Receiver instance.
       *
       * @param {Object} [options] Options object
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {String} [options.binaryType=nodebuffer] The type for binary data
       * @param {Object} [options.extensions] An object containing the negotiated
       *     extensions
       * @param {Boolean} [options.isServer=false] Specifies whether to operate in
       *     client or server mode
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       */
      constructor(options = {}) {
        super();
        this._allowSynchronousEvents = options.allowSynchronousEvents !== void 0 ? options.allowSynchronousEvents : true;
        this._binaryType = options.binaryType || BINARY_TYPES[0];
        this._extensions = options.extensions || {};
        this._isServer = !!options.isServer;
        this._maxBufferedChunks = options.maxBufferedChunks | 0;
        this._maxFragments = options.maxFragments | 0;
        this._maxPayload = options.maxPayload | 0;
        this._skipUTF8Validation = !!options.skipUTF8Validation;
        this[kWebSocket] = void 0;
        this._bufferedBytes = 0;
        this._buffers = [];
        this._compressed = false;
        this._payloadLength = 0;
        this._mask = void 0;
        this._fragmented = 0;
        this._masked = false;
        this._fin = false;
        this._opcode = 0;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._numFragments = 0;
        this._fragments = [];
        this._errored = false;
        this._loop = false;
        this._state = GET_INFO;
      }
      /**
       * Implements `Writable.prototype._write()`.
       *
       * @param {Buffer} chunk The chunk of data to write
       * @param {String} encoding The character encoding of `chunk`
       * @param {Function} cb Callback
       * @private
       */
      _write(chunk, encoding, cb) {
        if (this._opcode === 8 && this._state == GET_INFO) return cb();
        if (this._maxBufferedChunks > 0 && this._buffers.length >= this._maxBufferedChunks) {
          cb(
            this.createError(
              RangeError,
              "Too many buffered chunks",
              false,
              1008,
              "WS_ERR_TOO_MANY_BUFFERED_PARTS"
            )
          );
          return;
        }
        this._bufferedBytes += chunk.length;
        this._buffers.push(chunk);
        this.startLoop(cb);
      }
      /**
       * Consumes `n` bytes from the buffered data.
       *
       * @param {Number} n The number of bytes to consume
       * @return {Buffer} The consumed bytes
       * @private
       */
      consume(n) {
        this._bufferedBytes -= n;
        if (n === this._buffers[0].length) return this._buffers.shift();
        if (n < this._buffers[0].length) {
          const buf = this._buffers[0];
          this._buffers[0] = new FastBuffer(
            buf.buffer,
            buf.byteOffset + n,
            buf.length - n
          );
          return new FastBuffer(buf.buffer, buf.byteOffset, n);
        }
        const dst = Buffer.allocUnsafe(n);
        do {
          const buf = this._buffers[0];
          const offset = dst.length - n;
          if (n >= buf.length) {
            dst.set(this._buffers.shift(), offset);
          } else {
            dst.set(new Uint8Array(buf.buffer, buf.byteOffset, n), offset);
            this._buffers[0] = new FastBuffer(
              buf.buffer,
              buf.byteOffset + n,
              buf.length - n
            );
          }
          n -= buf.length;
        } while (n > 0);
        return dst;
      }
      /**
       * Starts the parsing loop.
       *
       * @param {Function} cb Callback
       * @private
       */
      startLoop(cb) {
        this._loop = true;
        do {
          switch (this._state) {
            case GET_INFO:
              this.getInfo(cb);
              break;
            case GET_PAYLOAD_LENGTH_16:
              this.getPayloadLength16(cb);
              break;
            case GET_PAYLOAD_LENGTH_64:
              this.getPayloadLength64(cb);
              break;
            case GET_MASK:
              this.getMask();
              break;
            case GET_DATA:
              this.getData(cb);
              break;
            case INFLATING:
            case DEFER_EVENT:
              this._loop = false;
              return;
          }
        } while (this._loop);
        if (!this._errored) cb();
      }
      /**
       * Reads the first two bytes of a frame.
       *
       * @param {Function} cb Callback
       * @private
       */
      getInfo(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        const buf = this.consume(2);
        if ((buf[0] & 48) !== 0) {
          const error = this.createError(
            RangeError,
            "RSV2 and RSV3 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_2_3"
          );
          cb(error);
          return;
        }
        const compressed = (buf[0] & 64) === 64;
        if (compressed && !this._extensions[PerMessageDeflate2.extensionName]) {
          const error = this.createError(
            RangeError,
            "RSV1 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_1"
          );
          cb(error);
          return;
        }
        this._fin = (buf[0] & 128) === 128;
        this._opcode = buf[0] & 15;
        this._payloadLength = buf[1] & 127;
        if (this._opcode === 0) {
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (!this._fragmented) {
            const error = this.createError(
              RangeError,
              "invalid opcode 0",
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._opcode = this._fragmented;
        } else if (this._opcode === 1 || this._opcode === 2) {
          if (this._fragmented) {
            const error = this.createError(
              RangeError,
              `invalid opcode ${this._opcode}`,
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._compressed = compressed;
        } else if (this._opcode > 7 && this._opcode < 11) {
          if (!this._fin) {
            const error = this.createError(
              RangeError,
              "FIN must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_FIN"
            );
            cb(error);
            return;
          }
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (this._payloadLength > 125 || this._opcode === 8 && this._payloadLength === 1) {
            const error = this.createError(
              RangeError,
              `invalid payload length ${this._payloadLength}`,
              true,
              1002,
              "WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH"
            );
            cb(error);
            return;
          }
        } else {
          const error = this.createError(
            RangeError,
            `invalid opcode ${this._opcode}`,
            true,
            1002,
            "WS_ERR_INVALID_OPCODE"
          );
          cb(error);
          return;
        }
        if (!this._fin && !this._fragmented) this._fragmented = this._opcode;
        this._masked = (buf[1] & 128) === 128;
        if (this._isServer) {
          if (!this._masked) {
            const error = this.createError(
              RangeError,
              "MASK must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_MASK"
            );
            cb(error);
            return;
          }
        } else if (this._masked) {
          const error = this.createError(
            RangeError,
            "MASK must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_MASK"
          );
          cb(error);
          return;
        }
        if (this._payloadLength === 126) this._state = GET_PAYLOAD_LENGTH_16;
        else if (this._payloadLength === 127) this._state = GET_PAYLOAD_LENGTH_64;
        else this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+16).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength16(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        this._payloadLength = this.consume(2).readUInt16BE(0);
        this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+64).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength64(cb) {
        if (this._bufferedBytes < 8) {
          this._loop = false;
          return;
        }
        const buf = this.consume(8);
        const num = buf.readUInt32BE(0);
        if (num > Math.pow(2, 53 - 32) - 1) {
          const error = this.createError(
            RangeError,
            "Unsupported WebSocket frame: payload length > 2^53 - 1",
            false,
            1009,
            "WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH"
          );
          cb(error);
          return;
        }
        this._payloadLength = num * Math.pow(2, 32) + buf.readUInt32BE(4);
        this.haveLength(cb);
      }
      /**
       * Payload length has been read.
       *
       * @param {Function} cb Callback
       * @private
       */
      haveLength(cb) {
        if (this._payloadLength && this._opcode < 8) {
          this._totalPayloadLength += this._payloadLength;
          if (this._totalPayloadLength > this._maxPayload && this._maxPayload > 0) {
            const error = this.createError(
              RangeError,
              "Max payload size exceeded",
              false,
              1009,
              "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
            );
            cb(error);
            return;
          }
        }
        if (this._masked) this._state = GET_MASK;
        else this._state = GET_DATA;
      }
      /**
       * Reads mask bytes.
       *
       * @private
       */
      getMask() {
        if (this._bufferedBytes < 4) {
          this._loop = false;
          return;
        }
        this._mask = this.consume(4);
        this._state = GET_DATA;
      }
      /**
       * Reads data bytes.
       *
       * @param {Function} cb Callback
       * @private
       */
      getData(cb) {
        let data = EMPTY_BUFFER;
        if (this._payloadLength) {
          if (this._bufferedBytes < this._payloadLength) {
            this._loop = false;
            return;
          }
          data = this.consume(this._payloadLength);
          if (this._masked && (this._mask[0] | this._mask[1] | this._mask[2] | this._mask[3]) !== 0) {
            unmask(data, this._mask);
          }
        }
        if (this._opcode > 7) {
          this.controlMessage(data, cb);
          return;
        }
        if (this._maxFragments > 0 && ++this._numFragments > this._maxFragments) {
          const error = this.createError(
            RangeError,
            "Too many message fragments",
            false,
            1008,
            "WS_ERR_TOO_MANY_BUFFERED_PARTS"
          );
          cb(error);
          return;
        }
        if (this._compressed) {
          this._state = INFLATING;
          this.decompress(data, cb);
          return;
        }
        if (data.length) {
          this._messageLength = this._totalPayloadLength;
          this._fragments.push(data);
        }
        this.dataMessage(cb);
      }
      /**
       * Decompresses data.
       *
       * @param {Buffer} data Compressed data
       * @param {Function} cb Callback
       * @private
       */
      decompress(data, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        perMessageDeflate.decompress(data, this._fin, (err, buf) => {
          if (err) return cb(err);
          if (buf.length) {
            this._messageLength += buf.length;
            if (this._messageLength > this._maxPayload && this._maxPayload > 0) {
              const error = this.createError(
                RangeError,
                "Max payload size exceeded",
                false,
                1009,
                "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
              );
              cb(error);
              return;
            }
            this._fragments.push(buf);
          }
          this.dataMessage(cb);
          if (this._state === GET_INFO) this.startLoop(cb);
        });
      }
      /**
       * Handles a data message.
       *
       * @param {Function} cb Callback
       * @private
       */
      dataMessage(cb) {
        if (!this._fin) {
          this._state = GET_INFO;
          return;
        }
        const messageLength = this._messageLength;
        const fragments = this._fragments;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._fragmented = 0;
        this._numFragments = 0;
        this._fragments = [];
        if (this._opcode === 2) {
          let data;
          if (this._binaryType === "nodebuffer") {
            data = concat(fragments, messageLength);
          } else if (this._binaryType === "arraybuffer") {
            data = toArrayBuffer(concat(fragments, messageLength));
          } else if (this._binaryType === "blob") {
            data = new Blob(fragments);
          } else {
            data = fragments;
          }
          if (this._allowSynchronousEvents) {
            this.emit("message", data, true);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", data, true);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        } else {
          const buf = concat(fragments, messageLength);
          if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
            const error = this.createError(
              Error,
              "invalid UTF-8 sequence",
              true,
              1007,
              "WS_ERR_INVALID_UTF8"
            );
            cb(error);
            return;
          }
          if (this._state === INFLATING || this._allowSynchronousEvents) {
            this.emit("message", buf, false);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", buf, false);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        }
      }
      /**
       * Handles a control message.
       *
       * @param {Buffer} data Data to handle
       * @return {(Error|RangeError|undefined)} A possible error
       * @private
       */
      controlMessage(data, cb) {
        if (this._opcode === 8) {
          if (data.length === 0) {
            this._loop = false;
            this.emit("conclude", 1005, EMPTY_BUFFER);
            this.end();
          } else {
            const code = data.readUInt16BE(0);
            if (!isValidStatusCode(code)) {
              const error = this.createError(
                RangeError,
                `invalid status code ${code}`,
                true,
                1002,
                "WS_ERR_INVALID_CLOSE_CODE"
              );
              cb(error);
              return;
            }
            const buf = new FastBuffer(
              data.buffer,
              data.byteOffset + 2,
              data.length - 2
            );
            if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
              const error = this.createError(
                Error,
                "invalid UTF-8 sequence",
                true,
                1007,
                "WS_ERR_INVALID_UTF8"
              );
              cb(error);
              return;
            }
            this._loop = false;
            this.emit("conclude", code, buf);
            this.end();
          }
          this._state = GET_INFO;
          return;
        }
        if (this._allowSynchronousEvents) {
          this.emit(this._opcode === 9 ? "ping" : "pong", data);
          this._state = GET_INFO;
        } else {
          this._state = DEFER_EVENT;
          setImmediate(() => {
            this.emit(this._opcode === 9 ? "ping" : "pong", data);
            this._state = GET_INFO;
            this.startLoop(cb);
          });
        }
      }
      /**
       * Builds an error object.
       *
       * @param {function(new:Error|RangeError)} ErrorCtor The error constructor
       * @param {String} message The error message
       * @param {Boolean} prefix Specifies whether or not to add a default prefix to
       *     `message`
       * @param {Number} statusCode The status code
       * @param {String} errorCode The exposed error code
       * @return {(Error|RangeError)} The error
       * @private
       */
      createError(ErrorCtor, message, prefix, statusCode, errorCode) {
        this._loop = false;
        this._errored = true;
        const err = new ErrorCtor(
          prefix ? `Invalid WebSocket frame: ${message}` : message
        );
        Error.captureStackTrace(err, this.createError);
        err.code = errorCode;
        err[kStatusCode] = statusCode;
        return err;
      }
    };
    module2.exports = Receiver2;
  }
});

// node_modules/ws/lib/sender.js
var require_sender = __commonJS({
  "node_modules/ws/lib/sender.js"(exports2, module2) {
    "use strict";
    var { Duplex } = require("stream");
    var { randomFillSync } = require("crypto");
    var {
      types: { isUint8Array }
    } = require("util");
    var PerMessageDeflate2 = require_permessage_deflate();
    var { EMPTY_BUFFER, kWebSocket, NOOP } = require_constants();
    var { isBlob, isValidStatusCode } = require_validation();
    var { mask: applyMask, toBuffer } = require_buffer_util();
    var kByteLength = Symbol("kByteLength");
    var maskBuffer = Buffer.alloc(4);
    var RANDOM_POOL_SIZE = 8 * 1024;
    var randomPool;
    var randomPoolPointer = RANDOM_POOL_SIZE;
    var DEFAULT = 0;
    var DEFLATING = 1;
    var GET_BLOB_DATA = 2;
    var Sender2 = class _Sender {
      /**
       * Creates a Sender instance.
       *
       * @param {Duplex} socket The connection socket
       * @param {Object} [extensions] An object containing the negotiated extensions
       * @param {Function} [generateMask] The function used to generate the masking
       *     key
       */
      constructor(socket, extensions, generateMask) {
        this._extensions = extensions || {};
        if (generateMask) {
          this._generateMask = generateMask;
          this._maskBuffer = Buffer.alloc(4);
        }
        this._socket = socket;
        this._firstFragment = true;
        this._compress = false;
        this._bufferedBytes = 0;
        this._queue = [];
        this._state = DEFAULT;
        this.onerror = NOOP;
        this[kWebSocket] = void 0;
      }
      /**
       * Frames a piece of data according to the HyBi WebSocket protocol.
       *
       * @param {(Buffer|String)} data The data to frame
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @return {(Buffer|String)[]} The framed data
       * @public
       */
      static frame(data, options) {
        let mask;
        let merge = false;
        let offset = 2;
        let skipMasking = false;
        if (options.mask) {
          mask = options.maskBuffer || maskBuffer;
          if (options.generateMask) {
            options.generateMask(mask);
          } else {
            if (randomPoolPointer === RANDOM_POOL_SIZE) {
              if (randomPool === void 0) {
                randomPool = Buffer.alloc(RANDOM_POOL_SIZE);
              }
              randomFillSync(randomPool, 0, RANDOM_POOL_SIZE);
              randomPoolPointer = 0;
            }
            mask[0] = randomPool[randomPoolPointer++];
            mask[1] = randomPool[randomPoolPointer++];
            mask[2] = randomPool[randomPoolPointer++];
            mask[3] = randomPool[randomPoolPointer++];
          }
          skipMasking = (mask[0] | mask[1] | mask[2] | mask[3]) === 0;
          offset = 6;
        }
        let dataLength;
        if (typeof data === "string") {
          if ((!options.mask || skipMasking) && options[kByteLength] !== void 0) {
            dataLength = options[kByteLength];
          } else {
            data = Buffer.from(data);
            dataLength = data.length;
          }
        } else {
          dataLength = data.length;
          merge = options.mask && options.readOnly && !skipMasking;
        }
        let payloadLength = dataLength;
        if (dataLength >= 65536) {
          offset += 8;
          payloadLength = 127;
        } else if (dataLength > 125) {
          offset += 2;
          payloadLength = 126;
        }
        const target = Buffer.allocUnsafe(merge ? dataLength + offset : offset);
        target[0] = options.fin ? options.opcode | 128 : options.opcode;
        if (options.rsv1) target[0] |= 64;
        target[1] = payloadLength;
        if (payloadLength === 126) {
          target.writeUInt16BE(dataLength, 2);
        } else if (payloadLength === 127) {
          target[2] = target[3] = 0;
          target.writeUIntBE(dataLength, 4, 6);
        }
        if (!options.mask) return [target, data];
        target[1] |= 128;
        target[offset - 4] = mask[0];
        target[offset - 3] = mask[1];
        target[offset - 2] = mask[2];
        target[offset - 1] = mask[3];
        if (skipMasking) return [target, data];
        if (merge) {
          applyMask(data, mask, target, offset, dataLength);
          return [target];
        }
        applyMask(data, mask, data, 0, dataLength);
        return [target, data];
      }
      /**
       * Sends a close message to the other peer.
       *
       * @param {Number} [code] The status code component of the body
       * @param {(String|Buffer)} [data] The message component of the body
       * @param {Boolean} [mask=false] Specifies whether or not to mask the message
       * @param {Function} [cb] Callback
       * @public
       */
      close(code, data, mask, cb) {
        let buf;
        if (code === void 0) {
          buf = EMPTY_BUFFER;
        } else if (typeof code !== "number" || !isValidStatusCode(code)) {
          throw new TypeError("First argument must be a valid error code number");
        } else if (data === void 0 || !data.length) {
          buf = Buffer.allocUnsafe(2);
          buf.writeUInt16BE(code, 0);
        } else {
          const length = Buffer.byteLength(data);
          if (length > 123) {
            throw new RangeError("The message must not be greater than 123 bytes");
          }
          buf = Buffer.allocUnsafe(2 + length);
          buf.writeUInt16BE(code, 0);
          if (typeof data === "string") {
            buf.write(data, 2);
          } else if (isUint8Array(data)) {
            buf.set(data, 2);
          } else {
            throw new TypeError("Second argument must be a string or a Uint8Array");
          }
        }
        const options = {
          [kByteLength]: buf.length,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 8,
          readOnly: false,
          rsv1: false
        };
        if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, buf, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(buf, options), cb);
        }
      }
      /**
       * Sends a ping message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      ping(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 9,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a pong message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      pong(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 10,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a data message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Object} options Options object
       * @param {Boolean} [options.binary=false] Specifies whether `data` is binary
       *     or text
       * @param {Boolean} [options.compress=false] Specifies whether or not to
       *     compress `data`
       * @param {Boolean} [options.fin=false] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Function} [cb] Callback
       * @public
       */
      send(data, options, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        let opcode = options.binary ? 2 : 1;
        let rsv1 = options.compress;
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (this._firstFragment) {
          this._firstFragment = false;
          if (rsv1 && perMessageDeflate && perMessageDeflate.params[perMessageDeflate._isServer ? "server_no_context_takeover" : "client_no_context_takeover"]) {
            rsv1 = byteLength >= perMessageDeflate._threshold;
          }
          this._compress = rsv1;
        } else {
          rsv1 = false;
          opcode = 0;
        }
        if (options.fin) this._firstFragment = true;
        const opts = {
          [kByteLength]: byteLength,
          fin: options.fin,
          generateMask: this._generateMask,
          mask: options.mask,
          maskBuffer: this._maskBuffer,
          opcode,
          readOnly,
          rsv1
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, this._compress, opts, cb]);
          } else {
            this.getBlobData(data, this._compress, opts, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, this._compress, opts, cb]);
        } else {
          this.dispatch(data, this._compress, opts, cb);
        }
      }
      /**
       * Gets the contents of a blob as binary data.
       *
       * @param {Blob} blob The blob
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     the data
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      getBlobData(blob, compress, options, cb) {
        this._bufferedBytes += options[kByteLength];
        this._state = GET_BLOB_DATA;
        blob.arrayBuffer().then((arrayBuffer) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while the blob was being read"
            );
            process.nextTick(callCallbacks, this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          const data = toBuffer(arrayBuffer);
          if (!compress) {
            this._state = DEFAULT;
            this.sendFrame(_Sender.frame(data, options), cb);
            this.dequeue();
          } else {
            this.dispatch(data, compress, options, cb);
          }
        }).catch((err) => {
          process.nextTick(onError, this, err, cb);
        });
      }
      /**
       * Dispatches a message.
       *
       * @param {(Buffer|String)} data The message to send
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     `data`
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      dispatch(data, compress, options, cb) {
        if (!compress) {
          this.sendFrame(_Sender.frame(data, options), cb);
          return;
        }
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        this._bufferedBytes += options[kByteLength];
        this._state = DEFLATING;
        perMessageDeflate.compress(data, options.fin, (_, buf) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while data was being compressed"
            );
            callCallbacks(this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          this._state = DEFAULT;
          options.readOnly = false;
          this.sendFrame(_Sender.frame(buf, options), cb);
          this.dequeue();
        });
      }
      /**
       * Executes queued send operations.
       *
       * @private
       */
      dequeue() {
        while (this._state === DEFAULT && this._queue.length) {
          const params = this._queue.shift();
          this._bufferedBytes -= params[3][kByteLength];
          Reflect.apply(params[0], this, params.slice(1));
        }
      }
      /**
       * Enqueues a send operation.
       *
       * @param {Array} params Send operation parameters.
       * @private
       */
      enqueue(params) {
        this._bufferedBytes += params[3][kByteLength];
        this._queue.push(params);
      }
      /**
       * Sends a frame.
       *
       * @param {(Buffer | String)[]} list The frame to send
       * @param {Function} [cb] Callback
       * @private
       */
      sendFrame(list, cb) {
        if (list.length === 2) {
          this._socket.cork();
          this._socket.write(list[0]);
          this._socket.write(list[1], cb);
          this._socket.uncork();
        } else {
          this._socket.write(list[0], cb);
        }
      }
    };
    module2.exports = Sender2;
    function callCallbacks(sender, err, cb) {
      if (typeof cb === "function") cb(err);
      for (let i = 0; i < sender._queue.length; i++) {
        const params = sender._queue[i];
        const callback = params[params.length - 1];
        if (typeof callback === "function") callback(err);
      }
    }
    function onError(sender, err, cb) {
      callCallbacks(sender, err, cb);
      sender.onerror(err);
    }
  }
});

// node_modules/ws/lib/event-target.js
var require_event_target = __commonJS({
  "node_modules/ws/lib/event-target.js"(exports2, module2) {
    "use strict";
    var { kForOnEventAttribute, kListener } = require_constants();
    var kCode = Symbol("kCode");
    var kData = Symbol("kData");
    var kError = Symbol("kError");
    var kMessage = Symbol("kMessage");
    var kReason = Symbol("kReason");
    var kTarget = Symbol("kTarget");
    var kType = Symbol("kType");
    var kWasClean = Symbol("kWasClean");
    var Event = class {
      /**
       * Create a new `Event`.
       *
       * @param {String} type The name of the event
       * @throws {TypeError} If the `type` argument is not specified
       */
      constructor(type) {
        this[kTarget] = null;
        this[kType] = type;
      }
      /**
       * @type {*}
       */
      get target() {
        return this[kTarget];
      }
      /**
       * @type {String}
       */
      get type() {
        return this[kType];
      }
    };
    Object.defineProperty(Event.prototype, "target", { enumerable: true });
    Object.defineProperty(Event.prototype, "type", { enumerable: true });
    var CloseEvent = class extends Event {
      /**
       * Create a new `CloseEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {Number} [options.code=0] The status code explaining why the
       *     connection was closed
       * @param {String} [options.reason=''] A human-readable string explaining why
       *     the connection was closed
       * @param {Boolean} [options.wasClean=false] Indicates whether or not the
       *     connection was cleanly closed
       */
      constructor(type, options = {}) {
        super(type);
        this[kCode] = options.code === void 0 ? 0 : options.code;
        this[kReason] = options.reason === void 0 ? "" : options.reason;
        this[kWasClean] = options.wasClean === void 0 ? false : options.wasClean;
      }
      /**
       * @type {Number}
       */
      get code() {
        return this[kCode];
      }
      /**
       * @type {String}
       */
      get reason() {
        return this[kReason];
      }
      /**
       * @type {Boolean}
       */
      get wasClean() {
        return this[kWasClean];
      }
    };
    Object.defineProperty(CloseEvent.prototype, "code", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "reason", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "wasClean", { enumerable: true });
    var ErrorEvent = class extends Event {
      /**
       * Create a new `ErrorEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.error=null] The error that generated this event
       * @param {String} [options.message=''] The error message
       */
      constructor(type, options = {}) {
        super(type);
        this[kError] = options.error === void 0 ? null : options.error;
        this[kMessage] = options.message === void 0 ? "" : options.message;
      }
      /**
       * @type {*}
       */
      get error() {
        return this[kError];
      }
      /**
       * @type {String}
       */
      get message() {
        return this[kMessage];
      }
    };
    Object.defineProperty(ErrorEvent.prototype, "error", { enumerable: true });
    Object.defineProperty(ErrorEvent.prototype, "message", { enumerable: true });
    var MessageEvent = class extends Event {
      /**
       * Create a new `MessageEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.data=null] The message content
       */
      constructor(type, options = {}) {
        super(type);
        this[kData] = options.data === void 0 ? null : options.data;
      }
      /**
       * @type {*}
       */
      get data() {
        return this[kData];
      }
    };
    Object.defineProperty(MessageEvent.prototype, "data", { enumerable: true });
    var EventTarget = {
      /**
       * Register an event listener.
       *
       * @param {String} type A string representing the event type to listen for
       * @param {(Function|Object)} handler The listener to add
       * @param {Object} [options] An options object specifies characteristics about
       *     the event listener
       * @param {Boolean} [options.once=false] A `Boolean` indicating that the
       *     listener should be invoked at most once after being added. If `true`,
       *     the listener would be automatically removed when invoked.
       * @public
       */
      addEventListener(type, handler, options = {}) {
        for (const listener of this.listeners(type)) {
          if (!options[kForOnEventAttribute] && listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            return;
          }
        }
        let wrapper;
        if (type === "message") {
          wrapper = function onMessage(data, isBinary) {
            const event = new MessageEvent("message", {
              data: isBinary ? data : data.toString()
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "close") {
          wrapper = function onClose(code, message) {
            const event = new CloseEvent("close", {
              code,
              reason: message.toString(),
              wasClean: this._closeFrameReceived && this._closeFrameSent
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "error") {
          wrapper = function onError(error) {
            const event = new ErrorEvent("error", {
              error,
              message: error.message
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "open") {
          wrapper = function onOpen() {
            const event = new Event("open");
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else {
          return;
        }
        wrapper[kForOnEventAttribute] = !!options[kForOnEventAttribute];
        wrapper[kListener] = handler;
        if (options.once) {
          this.once(type, wrapper);
        } else {
          this.on(type, wrapper);
        }
      },
      /**
       * Remove an event listener.
       *
       * @param {String} type A string representing the event type to remove
       * @param {(Function|Object)} handler The listener to remove
       * @public
       */
      removeEventListener(type, handler) {
        for (const listener of this.listeners(type)) {
          if (listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            this.removeListener(type, listener);
            break;
          }
        }
      }
    };
    module2.exports = {
      CloseEvent,
      ErrorEvent,
      Event,
      EventTarget,
      MessageEvent
    };
    function callListener(listener, thisArg, event) {
      if (typeof listener === "object" && listener.handleEvent) {
        listener.handleEvent.call(listener, event);
      } else {
        listener.call(thisArg, event);
      }
    }
  }
});

// node_modules/ws/lib/extension.js
var require_extension = __commonJS({
  "node_modules/ws/lib/extension.js"(exports2, module2) {
    "use strict";
    var { tokenChars } = require_validation();
    function push(dest, name, elem) {
      if (dest[name] === void 0) dest[name] = [elem];
      else dest[name].push(elem);
    }
    function parse(header) {
      const offers = /* @__PURE__ */ Object.create(null);
      let params = /* @__PURE__ */ Object.create(null);
      let mustUnescape = false;
      let isEscaping = false;
      let inQuotes = false;
      let extensionName;
      let paramName;
      let start = -1;
      let code = -1;
      let end = -1;
      let i = 0;
      for (; i < header.length; i++) {
        code = header.charCodeAt(i);
        if (extensionName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (i !== 0 && (code === 32 || code === 9)) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            const name = header.slice(start, end);
            if (code === 44) {
              push(offers, name, params);
              params = /* @__PURE__ */ Object.create(null);
            } else {
              extensionName = name;
            }
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else if (paramName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (code === 32 || code === 9) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            push(params, header.slice(start, end), true);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            start = end = -1;
          } else if (code === 61 && start !== -1 && end === -1) {
            paramName = header.slice(start, i);
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else {
          if (isEscaping) {
            if (tokenChars[code] !== 1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (start === -1) start = i;
            else if (!mustUnescape) mustUnescape = true;
            isEscaping = false;
          } else if (inQuotes) {
            if (tokenChars[code] === 1) {
              if (start === -1) start = i;
            } else if (code === 34 && start !== -1) {
              inQuotes = false;
              end = i;
            } else if (code === 92) {
              isEscaping = true;
            } else {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
          } else if (code === 34 && header.charCodeAt(i - 1) === 61) {
            inQuotes = true;
          } else if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (start !== -1 && (code === 32 || code === 9)) {
            if (end === -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            let value = header.slice(start, end);
            if (mustUnescape) {
              value = value.replace(/\\/g, "");
              mustUnescape = false;
            }
            push(params, paramName, value);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            paramName = void 0;
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        }
      }
      if (start === -1 || inQuotes || code === 32 || code === 9) {
        throw new SyntaxError("Unexpected end of input");
      }
      if (end === -1) end = i;
      const token = header.slice(start, end);
      if (extensionName === void 0) {
        push(offers, token, params);
      } else {
        if (paramName === void 0) {
          push(params, token, true);
        } else if (mustUnescape) {
          push(params, paramName, token.replace(/\\/g, ""));
        } else {
          push(params, paramName, token);
        }
        push(offers, extensionName, params);
      }
      return offers;
    }
    function format(extensions) {
      return Object.keys(extensions).map((extension3) => {
        let configurations = extensions[extension3];
        if (!Array.isArray(configurations)) configurations = [configurations];
        return configurations.map((params) => {
          return [extension3].concat(
            Object.keys(params).map((k) => {
              let values = params[k];
              if (!Array.isArray(values)) values = [values];
              return values.map((v) => v === true ? k : `${k}=${v}`).join("; ");
            })
          ).join("; ");
        }).join(", ");
      }).join(", ");
    }
    module2.exports = { format, parse };
  }
});

// node_modules/ws/lib/websocket.js
var require_websocket = __commonJS({
  "node_modules/ws/lib/websocket.js"(exports2, module2) {
    "use strict";
    var EventEmitter = require("events");
    var https2 = require("https");
    var http3 = require("http");
    var net = require("net");
    var tls = require("tls");
    var { randomBytes: randomBytes2, createHash: createHash6 } = require("crypto");
    var { Duplex, Readable } = require("stream");
    var { URL: URL2 } = require("url");
    var PerMessageDeflate2 = require_permessage_deflate();
    var Receiver2 = require_receiver();
    var Sender2 = require_sender();
    var { isBlob } = require_validation();
    var {
      BINARY_TYPES,
      CLOSE_TIMEOUT,
      EMPTY_BUFFER,
      GUID,
      kForOnEventAttribute,
      kListener,
      kStatusCode,
      kWebSocket,
      NOOP
    } = require_constants();
    var {
      EventTarget: { addEventListener, removeEventListener }
    } = require_event_target();
    var { format, parse } = require_extension();
    var { toBuffer } = require_buffer_util();
    var kAborted = Symbol("kAborted");
    var protocolVersions = [8, 13];
    var readyStates = ["CONNECTING", "OPEN", "CLOSING", "CLOSED"];
    var subprotocolRegex = /^[!#$%&'*+\-.0-9A-Z^_`|a-z~]+$/;
    var WebSocket2 = class _WebSocket extends EventEmitter {
      /**
       * Create a new `WebSocket`.
       *
       * @param {(String|URL)} address The URL to which to connect
       * @param {(String|String[])} [protocols] The subprotocols
       * @param {Object} [options] Connection options
       */
      constructor(address, protocols, options) {
        super();
        this._binaryType = BINARY_TYPES[0];
        this._closeCode = 1006;
        this._closeFrameReceived = false;
        this._closeFrameSent = false;
        this._closeMessage = EMPTY_BUFFER;
        this._closeTimer = null;
        this._errorEmitted = false;
        this._extensions = {};
        this._paused = false;
        this._protocol = "";
        this._readyState = _WebSocket.CONNECTING;
        this._receiver = null;
        this._sender = null;
        this._socket = null;
        if (address !== null) {
          this._bufferedAmount = 0;
          this._isServer = false;
          this._redirects = 0;
          if (protocols === void 0) {
            if (!options || options.protocols === void 0) {
              protocols = [];
            } else if (Array.isArray(options.protocols)) {
              protocols = options.protocols;
            } else {
              protocols = [options.protocols];
            }
          } else if (!Array.isArray(protocols)) {
            if (typeof protocols === "object" && protocols !== null) {
              options = protocols;
              if (options.protocols === void 0) {
                protocols = [];
              } else if (Array.isArray(options.protocols)) {
                protocols = options.protocols;
              } else {
                protocols = [options.protocols];
              }
            } else {
              protocols = [protocols];
            }
          }
          initAsClient(this, address, protocols, options);
        } else {
          this._autoPong = options.autoPong;
          this._closeTimeout = options.closeTimeout;
          this._isServer = true;
        }
      }
      /**
       * For historical reasons, the custom "nodebuffer" type is used by the default
       * instead of "blob".
       *
       * @type {String}
       */
      get binaryType() {
        return this._binaryType;
      }
      set binaryType(type) {
        if (!BINARY_TYPES.includes(type)) return;
        this._binaryType = type;
        if (this._receiver) this._receiver._binaryType = type;
      }
      /**
       * @type {Number}
       */
      get bufferedAmount() {
        if (!this._socket) return this._bufferedAmount;
        return this._socket._writableState.length + this._sender._bufferedBytes;
      }
      /**
       * @type {String}
       */
      get extensions() {
        return Object.keys(this._extensions).join();
      }
      /**
       * @type {Boolean}
       */
      get isPaused() {
        return this._paused;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onclose() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onerror() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onopen() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onmessage() {
        return null;
      }
      /**
       * @type {String}
       */
      get protocol() {
        return this._protocol;
      }
      /**
       * @type {Number}
       */
      get readyState() {
        return this._readyState;
      }
      /**
       * @type {String}
       */
      get url() {
        return this._url;
      }
      /**
       * Set up the socket and the internal resources.
       *
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Object} options Options object
       * @param {Boolean} [options.allowSynchronousEvents=false] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message size
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @private
       */
      setSocket(socket, head, options) {
        const receiver = new Receiver2({
          allowSynchronousEvents: options.allowSynchronousEvents,
          binaryType: this.binaryType,
          extensions: this._extensions,
          isServer: this._isServer,
          maxBufferedChunks: options.maxBufferedChunks,
          maxFragments: options.maxFragments,
          maxPayload: options.maxPayload,
          skipUTF8Validation: options.skipUTF8Validation
        });
        const sender = new Sender2(socket, this._extensions, options.generateMask);
        this._receiver = receiver;
        this._sender = sender;
        this._socket = socket;
        receiver[kWebSocket] = this;
        sender[kWebSocket] = this;
        socket[kWebSocket] = this;
        receiver.on("conclude", receiverOnConclude);
        receiver.on("drain", receiverOnDrain);
        receiver.on("error", receiverOnError);
        receiver.on("message", receiverOnMessage);
        receiver.on("ping", receiverOnPing);
        receiver.on("pong", receiverOnPong);
        sender.onerror = senderOnError;
        if (socket.setTimeout) socket.setTimeout(0);
        if (socket.setNoDelay) socket.setNoDelay();
        if (head.length > 0) socket.unshift(head);
        socket.on("close", socketOnClose);
        socket.on("data", socketOnData);
        socket.on("end", socketOnEnd);
        socket.on("error", socketOnError);
        this._readyState = _WebSocket.OPEN;
        this.emit("open");
      }
      /**
       * Emit the `'close'` event.
       *
       * @private
       */
      emitClose() {
        if (!this._socket) {
          this._readyState = _WebSocket.CLOSED;
          this.emit("close", this._closeCode, this._closeMessage);
          return;
        }
        if (this._extensions[PerMessageDeflate2.extensionName]) {
          this._extensions[PerMessageDeflate2.extensionName].cleanup();
        }
        this._receiver.removeAllListeners();
        this._readyState = _WebSocket.CLOSED;
        this.emit("close", this._closeCode, this._closeMessage);
      }
      /**
       * Start a closing handshake.
       *
       *          +----------+   +-----------+   +----------+
       *     - - -|ws.close()|-->|close frame|-->|ws.close()|- - -
       *    |     +----------+   +-----------+   +----------+     |
       *          +----------+   +-----------+         |
       * CLOSING  |ws.close()|<--|close frame|<--+-----+       CLOSING
       *          +----------+   +-----------+   |
       *    |           |                        |   +---+        |
       *                +------------------------+-->|fin| - - - -
       *    |         +---+                      |   +---+
       *     - - - - -|fin|<---------------------+
       *              +---+
       *
       * @param {Number} [code] Status code explaining why the connection is closing
       * @param {(String|Buffer)} [data] The reason why the connection is
       *     closing
       * @public
       */
      close(code, data) {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this.readyState === _WebSocket.CLOSING) {
          if (this._closeFrameSent && (this._closeFrameReceived || this._receiver._writableState.errorEmitted)) {
            this._socket.end();
          }
          return;
        }
        this._sender.close(code, data, !this._isServer, (err) => {
          if (err) return;
          this._closeFrameSent = true;
          if (this._closeFrameReceived || this._receiver._writableState.errorEmitted) {
            this._socket.end();
          }
        });
        this._readyState = _WebSocket.CLOSING;
        setCloseTimer(this);
      }
      /**
       * Pause the socket.
       *
       * @public
       */
      pause() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = true;
        this._socket.pause();
      }
      /**
       * Send a ping.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the ping is sent
       * @public
       */
      ping(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.ping(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Send a pong.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the pong is sent
       * @public
       */
      pong(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.pong(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Resume the socket.
       *
       * @public
       */
      resume() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = false;
        if (!this._receiver._writableState.needDrain) this._socket.resume();
      }
      /**
       * Send a data message.
       *
       * @param {*} data The message to send
       * @param {Object} [options] Options object
       * @param {Boolean} [options.binary] Specifies whether `data` is binary or
       *     text
       * @param {Boolean} [options.compress] Specifies whether or not to compress
       *     `data`
       * @param {Boolean} [options.fin=true] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when data is written out
       * @public
       */
      send(data, options, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof options === "function") {
          cb = options;
          options = {};
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        const opts = {
          binary: typeof data !== "string",
          mask: !this._isServer,
          compress: true,
          fin: true,
          ...options
        };
        if (!this._extensions[PerMessageDeflate2.extensionName]) {
          opts.compress = false;
        }
        this._sender.send(data || EMPTY_BUFFER, opts, cb);
      }
      /**
       * Forcibly close the connection.
       *
       * @public
       */
      terminate() {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this._socket) {
          this._readyState = _WebSocket.CLOSING;
          this._socket.destroy();
        }
      }
    };
    Object.defineProperty(WebSocket2, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket2.prototype, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket2, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket2.prototype, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket2, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket2.prototype, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket2, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    Object.defineProperty(WebSocket2.prototype, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    [
      "binaryType",
      "bufferedAmount",
      "extensions",
      "isPaused",
      "protocol",
      "readyState",
      "url"
    ].forEach((property) => {
      Object.defineProperty(WebSocket2.prototype, property, { enumerable: true });
    });
    ["open", "error", "close", "message"].forEach((method) => {
      Object.defineProperty(WebSocket2.prototype, `on${method}`, {
        enumerable: true,
        get() {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) return listener[kListener];
          }
          return null;
        },
        set(handler) {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) {
              this.removeListener(method, listener);
              break;
            }
          }
          if (typeof handler !== "function") return;
          this.addEventListener(method, handler, {
            [kForOnEventAttribute]: true
          });
        }
      });
    });
    WebSocket2.prototype.addEventListener = addEventListener;
    WebSocket2.prototype.removeEventListener = removeEventListener;
    module2.exports = WebSocket2;
    function initAsClient(websocket, address, protocols, options) {
      const opts = {
        allowSynchronousEvents: true,
        autoPong: true,
        closeTimeout: CLOSE_TIMEOUT,
        protocolVersion: protocolVersions[1],
        maxBufferedChunks: 256 * 1024,
        maxFragments: 16 * 1024,
        maxPayload: 100 * 1024 * 1024,
        skipUTF8Validation: false,
        perMessageDeflate: true,
        followRedirects: false,
        maxRedirects: 10,
        ...options,
        socketPath: void 0,
        hostname: void 0,
        protocol: void 0,
        protocols: void 0,
        timeout: void 0,
        method: "GET",
        host: void 0,
        path: void 0,
        port: void 0
      };
      websocket._autoPong = opts.autoPong;
      websocket._closeTimeout = opts.closeTimeout;
      if (!protocolVersions.includes(opts.protocolVersion)) {
        throw new RangeError(
          `Unsupported protocol version: ${opts.protocolVersion} (supported versions: ${protocolVersions.join(", ")})`
        );
      }
      let parsedUrl;
      if (address instanceof URL2) {
        parsedUrl = address;
      } else {
        try {
          parsedUrl = new URL2(address);
        } catch {
          throw new SyntaxError(`Invalid URL: ${address}`);
        }
      }
      if (parsedUrl.protocol === "http:") {
        parsedUrl.protocol = "ws:";
      } else if (parsedUrl.protocol === "https:") {
        parsedUrl.protocol = "wss:";
      }
      websocket._url = parsedUrl.href;
      const isSecure = parsedUrl.protocol === "wss:";
      const isIpcUrl = parsedUrl.protocol === "ws+unix:";
      let invalidUrlMessage;
      if (parsedUrl.protocol !== "ws:" && !isSecure && !isIpcUrl) {
        invalidUrlMessage = `The URL's protocol must be one of "ws:", "wss:", "http:", "https:", or "ws+unix:"`;
      } else if (isIpcUrl && !parsedUrl.pathname) {
        invalidUrlMessage = "The URL's pathname is empty";
      } else if (parsedUrl.hash) {
        invalidUrlMessage = "The URL contains a fragment identifier";
      }
      if (invalidUrlMessage) {
        const err = new SyntaxError(invalidUrlMessage);
        if (websocket._redirects === 0) {
          throw err;
        } else {
          emitErrorAndClose(websocket, err);
          return;
        }
      }
      const defaultPort = isSecure ? 443 : 80;
      const key = randomBytes2(16).toString("base64");
      const request2 = isSecure ? https2.request : http3.request;
      const protocolSet = /* @__PURE__ */ new Set();
      let perMessageDeflate;
      opts.createConnection = opts.createConnection || (isSecure ? tlsConnect : netConnect);
      opts.defaultPort = opts.defaultPort || defaultPort;
      opts.port = parsedUrl.port || defaultPort;
      opts.host = parsedUrl.hostname.startsWith("[") ? parsedUrl.hostname.slice(1, -1) : parsedUrl.hostname;
      opts.headers = {
        ...opts.headers,
        "Sec-WebSocket-Version": opts.protocolVersion,
        "Sec-WebSocket-Key": key,
        Connection: "Upgrade",
        Upgrade: "websocket"
      };
      opts.path = parsedUrl.pathname + parsedUrl.search;
      opts.timeout = opts.handshakeTimeout;
      if (opts.perMessageDeflate) {
        perMessageDeflate = new PerMessageDeflate2({
          ...opts.perMessageDeflate,
          isServer: false,
          maxPayload: opts.maxPayload
        });
        opts.headers["Sec-WebSocket-Extensions"] = format({
          [PerMessageDeflate2.extensionName]: perMessageDeflate.offer()
        });
      }
      if (protocols.length) {
        for (const protocol of protocols) {
          if (typeof protocol !== "string" || !subprotocolRegex.test(protocol) || protocolSet.has(protocol)) {
            throw new SyntaxError(
              "An invalid or duplicated subprotocol was specified"
            );
          }
          protocolSet.add(protocol);
        }
        opts.headers["Sec-WebSocket-Protocol"] = protocols.join(",");
      }
      if (opts.origin) {
        if (opts.protocolVersion < 13) {
          opts.headers["Sec-WebSocket-Origin"] = opts.origin;
        } else {
          opts.headers.Origin = opts.origin;
        }
      }
      if (parsedUrl.username || parsedUrl.password) {
        opts.auth = `${parsedUrl.username}:${parsedUrl.password}`;
      }
      if (isIpcUrl) {
        const parts = opts.path.split(":");
        opts.socketPath = parts[0];
        opts.path = parts[1];
      }
      let req;
      if (opts.followRedirects) {
        if (websocket._redirects === 0) {
          websocket._originalIpc = isIpcUrl;
          websocket._originalSecure = isSecure;
          websocket._originalHostOrSocketPath = isIpcUrl ? opts.socketPath : parsedUrl.host;
          const headers = options && options.headers;
          options = { ...options, headers: {} };
          if (headers) {
            for (const [key2, value] of Object.entries(headers)) {
              options.headers[key2.toLowerCase()] = value;
            }
          }
        } else if (websocket.listenerCount("redirect") === 0) {
          const isSameHost = isIpcUrl ? websocket._originalIpc ? opts.socketPath === websocket._originalHostOrSocketPath : false : websocket._originalIpc ? false : parsedUrl.host === websocket._originalHostOrSocketPath;
          if (!isSameHost || websocket._originalSecure && !isSecure) {
            delete opts.headers.authorization;
            delete opts.headers.cookie;
            if (!isSameHost) delete opts.headers.host;
            opts.auth = void 0;
          }
        }
        if (opts.auth && !options.headers.authorization) {
          options.headers.authorization = "Basic " + Buffer.from(opts.auth).toString("base64");
        }
        req = websocket._req = request2(opts);
        if (websocket._redirects) {
          websocket.emit("redirect", websocket.url, req);
        }
      } else {
        req = websocket._req = request2(opts);
      }
      if (opts.timeout) {
        req.on("timeout", () => {
          abortHandshake(websocket, req, "Opening handshake has timed out");
        });
      }
      req.on("error", (err) => {
        if (req === null || req[kAborted]) return;
        req = websocket._req = null;
        emitErrorAndClose(websocket, err);
      });
      req.on("response", (res) => {
        const location = res.headers.location;
        const statusCode = res.statusCode;
        if (location && opts.followRedirects && statusCode >= 300 && statusCode < 400) {
          if (++websocket._redirects > opts.maxRedirects) {
            abortHandshake(websocket, req, "Maximum redirects exceeded");
            return;
          }
          req.abort();
          let addr;
          try {
            addr = new URL2(location, address);
          } catch (e) {
            const err = new SyntaxError(`Invalid URL: ${location}`);
            emitErrorAndClose(websocket, err);
            return;
          }
          initAsClient(websocket, addr, protocols, options);
        } else if (!websocket.emit("unexpected-response", req, res)) {
          abortHandshake(
            websocket,
            req,
            `Unexpected server response: ${res.statusCode}`
          );
        }
      });
      req.on("upgrade", (res, socket, head) => {
        websocket.emit("upgrade", res);
        if (websocket.readyState !== WebSocket2.CONNECTING) return;
        req = websocket._req = null;
        const upgrade = res.headers.upgrade;
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          abortHandshake(websocket, socket, "Invalid Upgrade header");
          return;
        }
        const digest = createHash6("sha1").update(key + GUID).digest("base64");
        if (res.headers["sec-websocket-accept"] !== digest) {
          abortHandshake(websocket, socket, "Invalid Sec-WebSocket-Accept header");
          return;
        }
        const serverProt = res.headers["sec-websocket-protocol"];
        let protError;
        if (serverProt !== void 0) {
          if (!protocolSet.size) {
            protError = "Server sent a subprotocol but none was requested";
          } else if (!protocolSet.has(serverProt)) {
            protError = "Server sent an invalid subprotocol";
          }
        } else if (protocolSet.size) {
          protError = "Server sent no subprotocol";
        }
        if (protError) {
          abortHandshake(websocket, socket, protError);
          return;
        }
        if (serverProt) websocket._protocol = serverProt;
        const secWebSocketExtensions = res.headers["sec-websocket-extensions"];
        if (secWebSocketExtensions !== void 0) {
          if (!perMessageDeflate) {
            const message = "Server sent a Sec-WebSocket-Extensions header but no extension was requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          let extensions;
          try {
            extensions = parse(secWebSocketExtensions);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          const extensionNames = Object.keys(extensions);
          if (extensionNames.length !== 1 || extensionNames[0] !== PerMessageDeflate2.extensionName) {
            const message = "Server indicated an extension that was not requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          try {
            perMessageDeflate.accept(extensions[PerMessageDeflate2.extensionName]);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          websocket._extensions[PerMessageDeflate2.extensionName] = perMessageDeflate;
        }
        websocket.setSocket(socket, head, {
          allowSynchronousEvents: opts.allowSynchronousEvents,
          generateMask: opts.generateMask,
          maxBufferedChunks: opts.maxBufferedChunks,
          maxFragments: opts.maxFragments,
          maxPayload: opts.maxPayload,
          skipUTF8Validation: opts.skipUTF8Validation
        });
      });
      if (opts.finishRequest) {
        opts.finishRequest(req, websocket);
      } else {
        req.end();
      }
    }
    function emitErrorAndClose(websocket, err) {
      websocket._readyState = WebSocket2.CLOSING;
      websocket._errorEmitted = true;
      websocket.emit("error", err);
      websocket.emitClose();
    }
    function netConnect(options) {
      options.path = options.socketPath;
      return net.connect(options);
    }
    function tlsConnect(options) {
      options.path = void 0;
      if (!options.servername && options.servername !== "") {
        options.servername = net.isIP(options.host) ? "" : options.host;
      }
      return tls.connect(options);
    }
    function abortHandshake(websocket, stream, message) {
      websocket._readyState = WebSocket2.CLOSING;
      const err = new Error(message);
      Error.captureStackTrace(err, abortHandshake);
      if (stream.setHeader) {
        stream[kAborted] = true;
        stream.abort();
        if (stream.socket && !stream.socket.destroyed) {
          stream.socket.destroy();
        }
        process.nextTick(emitErrorAndClose, websocket, err);
      } else {
        stream.destroy(err);
        stream.once("error", websocket.emit.bind(websocket, "error"));
        stream.once("close", websocket.emitClose.bind(websocket));
      }
    }
    function sendAfterClose(websocket, data, cb) {
      if (data) {
        const length = isBlob(data) ? data.size : toBuffer(data).length;
        if (websocket._socket) websocket._sender._bufferedBytes += length;
        else websocket._bufferedAmount += length;
      }
      if (cb) {
        const err = new Error(
          `WebSocket is not open: readyState ${websocket.readyState} (${readyStates[websocket.readyState]})`
        );
        process.nextTick(cb, err);
      }
    }
    function receiverOnConclude(code, reason) {
      const websocket = this[kWebSocket];
      websocket._closeFrameReceived = true;
      websocket._closeMessage = reason;
      websocket._closeCode = code;
      if (websocket._socket[kWebSocket] === void 0) return;
      websocket._socket.removeListener("data", socketOnData);
      process.nextTick(resume, websocket._socket);
      if (code === 1005) websocket.close();
      else websocket.close(code, reason);
    }
    function receiverOnDrain() {
      const websocket = this[kWebSocket];
      if (!websocket.isPaused) websocket._socket.resume();
    }
    function receiverOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket._socket[kWebSocket] !== void 0) {
        websocket._socket.removeListener("data", socketOnData);
        process.nextTick(resume, websocket._socket);
        websocket.close(err[kStatusCode]);
      }
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function receiverOnFinish() {
      this[kWebSocket].emitClose();
    }
    function receiverOnMessage(data, isBinary) {
      this[kWebSocket].emit("message", data, isBinary);
    }
    function receiverOnPing(data) {
      const websocket = this[kWebSocket];
      if (websocket._autoPong) websocket.pong(data, !this._isServer, NOOP);
      websocket.emit("ping", data);
    }
    function receiverOnPong(data) {
      this[kWebSocket].emit("pong", data);
    }
    function resume(stream) {
      stream.resume();
    }
    function senderOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket.readyState === WebSocket2.CLOSED) return;
      if (websocket.readyState === WebSocket2.OPEN) {
        websocket._readyState = WebSocket2.CLOSING;
        setCloseTimer(websocket);
      }
      this._socket.end();
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function setCloseTimer(websocket) {
      websocket._closeTimer = setTimeout(
        websocket._socket.destroy.bind(websocket._socket),
        websocket._closeTimeout
      );
    }
    function socketOnClose() {
      const websocket = this[kWebSocket];
      this.removeListener("close", socketOnClose);
      this.removeListener("data", socketOnData);
      this.removeListener("end", socketOnEnd);
      websocket._readyState = WebSocket2.CLOSING;
      if (!this._readableState.endEmitted && !websocket._closeFrameReceived && !websocket._receiver._writableState.errorEmitted && this._readableState.length !== 0) {
        const chunk = this.read(this._readableState.length);
        websocket._receiver.write(chunk);
      }
      websocket._receiver.end();
      this[kWebSocket] = void 0;
      clearTimeout(websocket._closeTimer);
      if (websocket._receiver._writableState.finished || websocket._receiver._writableState.errorEmitted) {
        websocket.emitClose();
      } else {
        websocket._receiver.on("error", receiverOnFinish);
        websocket._receiver.on("finish", receiverOnFinish);
      }
    }
    function socketOnData(chunk) {
      if (!this[kWebSocket]._receiver.write(chunk)) {
        this.pause();
      }
    }
    function socketOnEnd() {
      const websocket = this[kWebSocket];
      websocket._readyState = WebSocket2.CLOSING;
      websocket._receiver.end();
      this.end();
    }
    function socketOnError() {
      const websocket = this[kWebSocket];
      this.removeListener("error", socketOnError);
      this.on("error", NOOP);
      if (websocket) {
        websocket._readyState = WebSocket2.CLOSING;
        this.destroy();
      }
    }
  }
});

// node_modules/ws/lib/stream.js
var require_stream = __commonJS({
  "node_modules/ws/lib/stream.js"(exports2, module2) {
    "use strict";
    var WebSocket2 = require_websocket();
    var { Duplex } = require("stream");
    function emitClose(stream) {
      stream.emit("close");
    }
    function duplexOnEnd() {
      if (!this.destroyed && this._writableState.finished) {
        this.destroy();
      }
    }
    function duplexOnError(err) {
      this.removeListener("error", duplexOnError);
      this.destroy();
      if (this.listenerCount("error") === 0) {
        this.emit("error", err);
      }
    }
    function createWebSocketStream2(ws, options) {
      let terminateOnDestroy = true;
      const duplex = new Duplex({
        ...options,
        autoDestroy: false,
        emitClose: false,
        objectMode: false,
        writableObjectMode: false
      });
      ws.on("message", function message(msg, isBinary) {
        const data = !isBinary && duplex._readableState.objectMode ? msg.toString() : msg;
        if (!duplex.push(data)) ws.pause();
      });
      ws.once("error", function error(err) {
        if (duplex.destroyed) return;
        terminateOnDestroy = false;
        duplex.destroy(err);
      });
      ws.once("close", function close() {
        if (duplex.destroyed) return;
        duplex.push(null);
      });
      duplex._destroy = function(err, callback) {
        if (ws.readyState === ws.CLOSED) {
          callback(err);
          process.nextTick(emitClose, duplex);
          return;
        }
        let called = false;
        ws.once("error", function error(err2) {
          called = true;
          callback(err2);
        });
        ws.once("close", function close() {
          if (!called) callback(err);
          process.nextTick(emitClose, duplex);
        });
        if (terminateOnDestroy) ws.terminate();
      };
      duplex._final = function(callback) {
        if (ws.readyState === ws.CONNECTING) {
          ws.once("open", function open() {
            duplex._final(callback);
          });
          return;
        }
        if (ws._socket === null) return;
        if (ws._socket._writableState.finished) {
          callback();
          if (duplex._readableState.endEmitted) duplex.destroy();
        } else {
          ws._socket.once("finish", function finish() {
            callback();
          });
          ws.close();
        }
      };
      duplex._read = function() {
        if (ws.isPaused) ws.resume();
      };
      duplex._write = function(chunk, encoding, callback) {
        if (ws.readyState === ws.CONNECTING) {
          ws.once("open", function open() {
            duplex._write(chunk, encoding, callback);
          });
          return;
        }
        ws.send(chunk, callback);
      };
      duplex.on("end", duplexOnEnd);
      duplex.on("error", duplexOnError);
      return duplex;
    }
    module2.exports = createWebSocketStream2;
  }
});

// node_modules/ws/lib/subprotocol.js
var require_subprotocol = __commonJS({
  "node_modules/ws/lib/subprotocol.js"(exports2, module2) {
    "use strict";
    var { tokenChars } = require_validation();
    function parse(header) {
      const protocols = /* @__PURE__ */ new Set();
      let start = -1;
      let end = -1;
      let i = 0;
      for (i; i < header.length; i++) {
        const code = header.charCodeAt(i);
        if (end === -1 && tokenChars[code] === 1) {
          if (start === -1) start = i;
        } else if (i !== 0 && (code === 32 || code === 9)) {
          if (end === -1 && start !== -1) end = i;
        } else if (code === 44) {
          if (start === -1) {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
          if (end === -1) end = i;
          const protocol2 = header.slice(start, end);
          if (protocols.has(protocol2)) {
            throw new SyntaxError(`The "${protocol2}" subprotocol is duplicated`);
          }
          protocols.add(protocol2);
          start = end = -1;
        } else {
          throw new SyntaxError(`Unexpected character at index ${i}`);
        }
      }
      if (start === -1 || end !== -1) {
        throw new SyntaxError("Unexpected end of input");
      }
      const protocol = header.slice(start, i);
      if (protocols.has(protocol)) {
        throw new SyntaxError(`The "${protocol}" subprotocol is duplicated`);
      }
      protocols.add(protocol);
      return protocols;
    }
    module2.exports = { parse };
  }
});

// node_modules/ws/lib/websocket-server.js
var require_websocket_server = __commonJS({
  "node_modules/ws/lib/websocket-server.js"(exports2, module2) {
    "use strict";
    var EventEmitter = require("events");
    var http3 = require("http");
    var { Duplex } = require("stream");
    var { createHash: createHash6 } = require("crypto");
    var extension3 = require_extension();
    var PerMessageDeflate2 = require_permessage_deflate();
    var subprotocol2 = require_subprotocol();
    var WebSocket2 = require_websocket();
    var { CLOSE_TIMEOUT, GUID, kWebSocket } = require_constants();
    var keyRegex = /^[+/0-9A-Za-z]{22}==$/;
    var RUNNING = 0;
    var CLOSING = 1;
    var CLOSED = 2;
    var WebSocketServer2 = class extends EventEmitter {
      /**
       * Create a `WebSocketServer` instance.
       *
       * @param {Object} options Configuration options
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Boolean} [options.autoPong=true] Specifies whether or not to
       *     automatically send a pong in response to a ping
       * @param {Number} [options.backlog=511] The maximum length of the queue of
       *     pending connections
       * @param {Boolean} [options.clientTracking=true] Specifies whether or not to
       *     track clients
       * @param {Number} [options.closeTimeout=30000] Duration in milliseconds to
       *     wait for the closing handshake to finish after `websocket.close()` is
       *     called
       * @param {Function} [options.handleProtocols] A hook to handle protocols
       * @param {String} [options.host] The hostname where to bind the server
       * @param {Number} [options.maxBufferedChunks=262144] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=16384] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=104857600] The maximum allowed message
       *     size
       * @param {Boolean} [options.noServer=false] Enable no server mode
       * @param {String} [options.path] Accept only connections matching this path
       * @param {(Boolean|Object)} [options.perMessageDeflate=false] Enable/disable
       *     permessage-deflate
       * @param {Number} [options.port] The port where to bind the server
       * @param {(http.Server|https.Server)} [options.server] A pre-created HTTP/S
       *     server to use
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @param {Function} [options.verifyClient] A hook to reject connections
       * @param {Function} [options.WebSocket=WebSocket] Specifies the `WebSocket`
       *     class to use. It must be the `WebSocket` class or class that extends it
       * @param {Function} [callback] A listener for the `listening` event
       */
      constructor(options, callback) {
        super();
        options = {
          allowSynchronousEvents: true,
          autoPong: true,
          maxBufferedChunks: 256 * 1024,
          maxFragments: 16 * 1024,
          maxPayload: 100 * 1024 * 1024,
          skipUTF8Validation: false,
          perMessageDeflate: false,
          handleProtocols: null,
          clientTracking: true,
          closeTimeout: CLOSE_TIMEOUT,
          verifyClient: null,
          noServer: false,
          backlog: null,
          // use default (511 as implemented in net.js)
          server: null,
          host: null,
          path: null,
          port: null,
          WebSocket: WebSocket2,
          ...options
        };
        if (options.port == null && !options.server && !options.noServer || options.port != null && (options.server || options.noServer) || options.server && options.noServer) {
          throw new TypeError(
            'One and only one of the "port", "server", or "noServer" options must be specified'
          );
        }
        if (options.port != null) {
          this._server = http3.createServer((req, res) => {
            const body = http3.STATUS_CODES[426];
            res.writeHead(426, {
              "Content-Length": body.length,
              "Content-Type": "text/plain"
            });
            res.end(body);
          });
          this._server.listen(
            options.port,
            options.host,
            options.backlog,
            callback
          );
        } else if (options.server) {
          this._server = options.server;
        }
        if (this._server) {
          const emitConnection = this.emit.bind(this, "connection");
          this._removeListeners = addListeners(this._server, {
            listening: this.emit.bind(this, "listening"),
            error: this.emit.bind(this, "error"),
            upgrade: (req, socket, head) => {
              this.handleUpgrade(req, socket, head, emitConnection);
            }
          });
        }
        if (options.perMessageDeflate === true) options.perMessageDeflate = {};
        if (options.clientTracking) {
          this.clients = /* @__PURE__ */ new Set();
          this._shouldEmitClose = false;
        }
        this.options = options;
        this._state = RUNNING;
      }
      /**
       * Returns the bound address, the address family name, and port of the server
       * as reported by the operating system if listening on an IP socket.
       * If the server is listening on a pipe or UNIX domain socket, the name is
       * returned as a string.
       *
       * @return {(Object|String|null)} The address of the server
       * @public
       */
      address() {
        if (this.options.noServer) {
          throw new Error('The server is operating in "noServer" mode');
        }
        if (!this._server) return null;
        return this._server.address();
      }
      /**
       * Stop the server from accepting new connections and emit the `'close'` event
       * when all existing connections are closed.
       *
       * @param {Function} [cb] A one-time listener for the `'close'` event
       * @public
       */
      close(cb) {
        if (this._state === CLOSED) {
          if (cb) {
            this.once("close", () => {
              cb(new Error("The server is not running"));
            });
          }
          process.nextTick(emitClose, this);
          return;
        }
        if (cb) this.once("close", cb);
        if (this._state === CLOSING) return;
        this._state = CLOSING;
        if (this.options.noServer || this.options.server) {
          if (this._server) {
            this._removeListeners();
            this._removeListeners = this._server = null;
          }
          if (this.clients) {
            if (!this.clients.size) {
              process.nextTick(emitClose, this);
            } else {
              this._shouldEmitClose = true;
            }
          } else {
            process.nextTick(emitClose, this);
          }
        } else {
          const server = this._server;
          this._removeListeners();
          this._removeListeners = this._server = null;
          server.close(() => {
            emitClose(this);
          });
        }
      }
      /**
       * See if a given request should be handled by this server instance.
       *
       * @param {http.IncomingMessage} req Request object to inspect
       * @return {Boolean} `true` if the request is valid, else `false`
       * @public
       */
      shouldHandle(req) {
        if (this.options.path) {
          const index = req.url.indexOf("?");
          const pathname = index !== -1 ? req.url.slice(0, index) : req.url;
          if (pathname !== this.options.path) return false;
        }
        return true;
      }
      /**
       * Handle a HTTP Upgrade request.
       *
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @public
       */
      handleUpgrade(req, socket, head, cb) {
        socket.on("error", socketOnError);
        const key = req.headers["sec-websocket-key"];
        const upgrade = req.headers.upgrade;
        const version = +req.headers["sec-websocket-version"];
        if (req.method !== "GET") {
          const message = "Invalid HTTP method";
          abortHandshakeOrEmitwsClientError(this, req, socket, 405, message);
          return;
        }
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          const message = "Invalid Upgrade header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (key === void 0 || !keyRegex.test(key)) {
          const message = "Missing or invalid Sec-WebSocket-Key header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (version !== 13 && version !== 8) {
          const message = "Missing or invalid Sec-WebSocket-Version header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message, {
            "Sec-WebSocket-Version": "13, 8"
          });
          return;
        }
        if (!this.shouldHandle(req)) {
          abortHandshake(socket, 400);
          return;
        }
        const secWebSocketProtocol = req.headers["sec-websocket-protocol"];
        let protocols = /* @__PURE__ */ new Set();
        if (secWebSocketProtocol !== void 0) {
          try {
            protocols = subprotocol2.parse(secWebSocketProtocol);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Protocol header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        const secWebSocketExtensions = req.headers["sec-websocket-extensions"];
        const extensions = {};
        if (this.options.perMessageDeflate && secWebSocketExtensions !== void 0) {
          const perMessageDeflate = new PerMessageDeflate2({
            ...this.options.perMessageDeflate,
            isServer: true,
            maxPayload: this.options.maxPayload
          });
          try {
            const offers = extension3.parse(secWebSocketExtensions);
            if (offers[PerMessageDeflate2.extensionName]) {
              perMessageDeflate.accept(offers[PerMessageDeflate2.extensionName]);
              extensions[PerMessageDeflate2.extensionName] = perMessageDeflate;
            }
          } catch (err) {
            const message = "Invalid or unacceptable Sec-WebSocket-Extensions header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        if (this.options.verifyClient) {
          const info = {
            origin: req.headers[`${version === 8 ? "sec-websocket-origin" : "origin"}`],
            secure: !!(req.socket.authorized || req.socket.encrypted),
            req
          };
          if (this.options.verifyClient.length === 2) {
            this.options.verifyClient(info, (verified, code, message, headers) => {
              if (!verified) {
                return abortHandshake(socket, code || 401, message, headers);
              }
              this.completeUpgrade(
                extensions,
                key,
                protocols,
                req,
                socket,
                head,
                cb
              );
            });
            return;
          }
          if (!this.options.verifyClient(info)) return abortHandshake(socket, 401);
        }
        this.completeUpgrade(extensions, key, protocols, req, socket, head, cb);
      }
      /**
       * Upgrade the connection to WebSocket.
       *
       * @param {Object} extensions The accepted extensions
       * @param {String} key The value of the `Sec-WebSocket-Key` header
       * @param {Set} protocols The subprotocols
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @throws {Error} If called more than once with the same socket
       * @private
       */
      completeUpgrade(extensions, key, protocols, req, socket, head, cb) {
        if (!socket.readable || !socket.writable) return socket.destroy();
        if (socket[kWebSocket]) {
          throw new Error(
            "server.handleUpgrade() was called more than once with the same socket, possibly due to a misconfiguration"
          );
        }
        if (this._state > RUNNING) return abortHandshake(socket, 503);
        const digest = createHash6("sha1").update(key + GUID).digest("base64");
        const headers = [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${digest}`
        ];
        const ws = new this.options.WebSocket(null, void 0, this.options);
        if (protocols.size) {
          const protocol = this.options.handleProtocols ? this.options.handleProtocols(protocols, req) : protocols.values().next().value;
          if (protocol) {
            headers.push(`Sec-WebSocket-Protocol: ${protocol}`);
            ws._protocol = protocol;
          }
        }
        if (extensions[PerMessageDeflate2.extensionName]) {
          const params = extensions[PerMessageDeflate2.extensionName].params;
          const value = extension3.format({
            [PerMessageDeflate2.extensionName]: [params]
          });
          headers.push(`Sec-WebSocket-Extensions: ${value}`);
          ws._extensions = extensions;
        }
        this.emit("headers", headers, req);
        socket.write(headers.concat("\r\n").join("\r\n"));
        socket.removeListener("error", socketOnError);
        ws.setSocket(socket, head, {
          allowSynchronousEvents: this.options.allowSynchronousEvents,
          maxBufferedChunks: this.options.maxBufferedChunks,
          maxFragments: this.options.maxFragments,
          maxPayload: this.options.maxPayload,
          skipUTF8Validation: this.options.skipUTF8Validation
        });
        if (this.clients) {
          this.clients.add(ws);
          ws.on("close", () => {
            this.clients.delete(ws);
            if (this._shouldEmitClose && !this.clients.size) {
              process.nextTick(emitClose, this);
            }
          });
        }
        cb(ws, req);
      }
    };
    module2.exports = WebSocketServer2;
    function addListeners(server, map) {
      for (const event of Object.keys(map)) server.on(event, map[event]);
      return function removeListeners() {
        for (const event of Object.keys(map)) {
          server.removeListener(event, map[event]);
        }
      };
    }
    function emitClose(server) {
      server._state = CLOSED;
      server.emit("close");
    }
    function socketOnError() {
      this.destroy();
    }
    function abortHandshake(socket, code, message, headers) {
      message = message || http3.STATUS_CODES[code];
      headers = {
        Connection: "close",
        "Content-Type": "text/html",
        "Content-Length": Buffer.byteLength(message),
        ...headers
      };
      socket.once("finish", socket.destroy);
      socket.end(
        `HTTP/1.1 ${code} ${http3.STATUS_CODES[code]}\r
` + Object.keys(headers).map((h) => `${h}: ${headers[h]}`).join("\r\n") + "\r\n\r\n" + message
      );
    }
    function abortHandshakeOrEmitwsClientError(server, req, socket, code, message, headers) {
      if (server.listenerCount("wsClientError")) {
        const err = new Error(message);
        Error.captureStackTrace(err, abortHandshakeOrEmitwsClientError);
        server.emit("wsClientError", err, socket, req);
      } else {
        abortHandshake(socket, code, message, headers);
      }
    }
  }
});

// src/worker.mjs
var import_node_readline = __toESM(require("node:readline"), 1);

// node_modules/@tencent-connect/qqbot-nodejs/dist/QQBot.js
var fs3 = __toESM(require("node:fs"), 1);
var path = __toESM(require("node:path"), 1);

// node_modules/@tencent-connect/qqbot-nodejs/dist/middleware/types.js
async function runMiddlewareChain(middlewares, ctx) {
  let index = -1;
  const dispatch = async (i) => {
    if (i <= index) {
      throw new Error("next() called multiple times");
    }
    index = i;
    if (ctx.stopped) {
      return;
    }
    if (i >= middlewares.length) {
      return;
    }
    const fn = middlewares[i];
    if (!fn) {
      return;
    }
    await fn(ctx, () => dispatch(i + 1));
  };
  await dispatch(0);
  return !ctx.stopped;
}
function createMiddlewareContext(params) {
  const receivedAt = Date.now();
  let stopped = false;
  let stopReason;
  const ac = new AbortController();
  const ctx = {
    bot: params.bot,
    message: params.message,
    replyTarget: params.message.replyTarget,
    state: {},
    log: params.log,
    stop(reason) {
      stopped = true;
      stopReason = reason;
    },
    get stopped() {
      return stopped;
    },
    get stopReason() {
      return stopReason;
    },
    get signal() {
      return ac.signal;
    },
    abort(reason) {
      ac.abort(reason);
      stopped = true;
      stopReason = reason ?? "aborted";
    },
    get aborted() {
      return ac.signal.aborted;
    },
    receivedAt
  };
  return ctx;
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/types.js
var ApiError = class extends Error {
  httpStatus;
  path;
  bizCode;
  bizMessage;
  name = "ApiError";
  constructor(message, httpStatus, path5, bizCode, bizMessage) {
    super(message);
    this.httpStatus = httpStatus;
    this.path = path5;
    this.bizCode = bizCode;
    this.bizMessage = bizMessage;
  }
};
var MediaFileType;
(function(MediaFileType2) {
  MediaFileType2[MediaFileType2["IMAGE"] = 1] = "IMAGE";
  MediaFileType2[MediaFileType2["VIDEO"] = 2] = "VIDEO";
  MediaFileType2[MediaFileType2["VOICE"] = 3] = "VOICE";
  MediaFileType2[MediaFileType2["FILE"] = 4] = "FILE";
})(MediaFileType || (MediaFileType = {}));
var StreamInputMode = {
  REPLACE: "replace"
};
var StreamInputState = {
  GENERATING: 1,
  DONE: 10
};
var StreamContentType = {
  MARKDOWN: "markdown"
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/utils/format.js
function formatErrorMessage(err) {
  if (err instanceof Error) {
    let formatted = err.message || err.name || "Error";
    let cause = err.cause;
    const seen = /* @__PURE__ */ new Set([err]);
    while (cause && !seen.has(cause)) {
      seen.add(cause);
      if (cause instanceof Error) {
        if (cause.message) {
          formatted += ` | ${cause.message}`;
        }
        cause = cause.cause;
      } else if (typeof cause === "string") {
        formatted += ` | ${cause}`;
        break;
      } else {
        break;
      }
    }
    return formatted;
  }
  if (typeof err === "string") {
    return err;
  }
  if (err === null || err === void 0 || typeof err === "number" || typeof err === "boolean" || typeof err === "bigint") {
    return String(err);
  }
  try {
    return JSON.stringify(err);
  } catch {
    return Object.prototype.toString.call(err);
  }
}
function formatFileSize(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(2)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  }
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/api-client.js
var DEFAULT_BASE_URL = "https://api.sgroup.qq.com";
var DEFAULT_TIMEOUT_MS = 3e4;
var FILE_UPLOAD_TIMEOUT_MS = 12e4;
var ApiClient = class {
  baseUrl;
  defaultTimeoutMs;
  fileUploadTimeoutMs;
  logger;
  resolveUserAgent;
  constructor(config = {}) {
    this.baseUrl = config.baseUrl ?? DEFAULT_BASE_URL;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fileUploadTimeoutMs = config.fileUploadTimeoutMs ?? FILE_UPLOAD_TIMEOUT_MS;
    this.logger = config.logger;
    const ua = config.userAgent ?? "qqbot-nodejs/unknown";
    this.resolveUserAgent = typeof ua === "function" ? ua : () => ua;
  }
  async request(accessToken, method, path5, body, options) {
    const url = `${this.baseUrl}${path5}`;
    const headers = {
      Authorization: `QQBot ${accessToken}`,
      "Content-Type": "application/json",
      "User-Agent": this.resolveUserAgent()
    };
    const isFileUpload = options?.uploadRequest === true || path5.includes("/files") || path5.includes("/upload_prepare") || path5.includes("/upload_part_finish");
    const timeout = options?.timeoutMs ?? (isFileUpload ? this.fileUploadTimeoutMs : this.defaultTimeoutMs);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    const fetchInit = { method, headers, signal: controller.signal };
    if (body) {
      fetchInit.body = JSON.stringify(body);
    }
    this.logger?.debug?.(`[qqbot:api] >>> ${method} ${url} (timeout: ${timeout}ms)`);
    if (body && this.logger?.debug) {
      const logBody = { ...body };
      for (const key of options?.redactBodyKeys ?? ["file_data"]) {
        if (typeof logBody[key] === "string") {
          logBody[key] = `<redacted ${logBody[key].length} chars>`;
        }
      }
      this.logger.debug(`[qqbot:api] >>> Body: ${JSON.stringify(logBody)}`);
    }
    let res;
    try {
      res = await fetch(url, fetchInit);
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === "AbortError") {
        this.logger?.error?.(`[qqbot:api] <<< Timeout after ${timeout}ms`);
        throw new ApiError(`Request timeout [${path5}]: exceeded ${timeout}ms`, 0, path5);
      }
      this.logger?.error?.(`[qqbot:api] <<< Network error: ${formatErrorMessage(err)}`);
      throw new ApiError(`Network error [${path5}]: ${formatErrorMessage(err)}`, 0, path5);
    } finally {
      clearTimeout(timeoutId);
    }
    const traceId = res.headers.get("x-tps-trace-id") ?? "";
    this.logger?.info?.(`[qqbot:api] <<< Status: ${res.status} ${res.statusText}${traceId ? ` | TraceId: ${traceId}` : ""}`);
    let rawBody;
    try {
      rawBody = await res.text();
    } catch (err) {
      throw new ApiError(`Failed to read response [${path5}]: ${formatErrorMessage(err)}`, res.status, path5);
    }
    this.logger?.debug?.(`[qqbot:api] <<< Body: ${rawBody}`);
    const contentType = res.headers.get("content-type") ?? "";
    const isHtmlResponse = contentType.includes("text/html") || rawBody.trimStart().startsWith("<");
    if (!res.ok) {
      if (isHtmlResponse) {
        const statusHint = res.status === 502 || res.status === 503 || res.status === 504 ? "\u8C03\u7528\u53D1\u751F\u5F02\u5E38\uFF0C\u8BF7\u7A0D\u5019\u91CD\u8BD5" : res.status === 429 ? "\u8BF7\u6C42\u8FC7\u4E8E\u9891\u7E41\uFF0C\u5DF2\u88AB\u9650\u6D41" : `\u5F00\u653E\u5E73\u53F0\u8FD4\u56DE HTTP ${res.status}`;
        throw new ApiError(`${statusHint}\uFF08${path5}\uFF09\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5`, res.status, path5);
      }
      try {
        const error = JSON.parse(rawBody);
        const bizCode = error.code ?? error.err_code;
        throw new ApiError(`API Error [${path5}]: ${error.message ?? rawBody}`, res.status, path5, bizCode, error.message);
      } catch (parseErr) {
        if (parseErr instanceof ApiError) {
          throw parseErr;
        }
        throw new ApiError(`API Error [${path5}] HTTP ${res.status}: ${rawBody.slice(0, 200)}`, res.status, path5);
      }
    }
    if (isHtmlResponse) {
      throw new ApiError(`QQ \u670D\u52A1\u7AEF\u8FD4\u56DE\u4E86\u975E JSON \u54CD\u5E94\uFF08${path5}\uFF09\uFF0C\u53EF\u80FD\u662F\u4E34\u65F6\u6545\u969C\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5`, res.status, path5);
    }
    try {
      return JSON.parse(rawBody);
    } catch {
      throw new ApiError(`\u5F00\u653E\u5E73\u53F0\u54CD\u5E94\u683C\u5F0F\u5F02\u5E38\uFF08${path5}\uFF09\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5`, res.status, path5);
    }
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/media-chunked.js
var crypto2 = __toESM(require("node:crypto"), 1);
var fs = __toESM(require("node:fs"), 1);
var https = __toESM(require("node:https"), 1);

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/retry.js
async function withRetry(fn, policy, persistentPolicy, logger) {
  let lastError = null;
  for (let attempt = 0; attempt <= policy.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(formatErrorMessage(err));
      if (persistentPolicy?.shouldPersistRetry(lastError)) {
        (logger?.warn ?? logger?.error)?.(`[qqbot:retry] Hit persistent-retry trigger, entering persistent loop (timeout=${persistentPolicy.timeoutMs / 1e3}s)`);
        return await persistentRetryLoop(fn, persistentPolicy, logger);
      }
      if (policy.shouldRetry?.(lastError, attempt) === false) {
        throw lastError;
      }
      if (attempt < policy.maxRetries) {
        const delay = policy.backoff === "exponential" ? policy.baseDelayMs * 2 ** attempt : policy.baseDelayMs;
        logger?.debug?.(`[qqbot:retry] Attempt ${attempt + 1} failed, retrying in ${delay}ms: ${lastError.message.slice(0, 100)}`);
        await sleep(delay);
      }
    }
  }
  throw lastError;
}
async function persistentRetryLoop(fn, policy, logger) {
  const deadline = Date.now() + policy.timeoutMs;
  let attempt = 0;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const result = await fn();
      logger?.debug?.(`[qqbot:retry] Persistent retry succeeded after ${attempt} retries`);
      return result;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(formatErrorMessage(err));
      if (!policy.shouldPersistRetry(lastError)) {
        logger?.error?.(`[qqbot:retry] Persistent retry: error is no longer retryable, aborting`);
        throw lastError;
      }
      attempt++;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        break;
      }
      const actualDelay = Math.min(policy.intervalMs, remaining);
      (logger?.warn ?? logger?.error)?.(`[qqbot:retry] Persistent retry #${attempt}: retrying in ${actualDelay}ms (remaining=${Math.round(remaining / 1e3)}s)`);
      await sleep(actualDelay);
    }
  }
  logger?.error?.(`[qqbot:retry] Persistent retry timed out after ${policy.timeoutMs / 1e3}s (${attempt} attempts)`);
  throw lastError ?? new Error(`Persistent retry timed out (${policy.timeoutMs / 1e3}s)`);
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
var UPLOAD_RETRY_POLICY = {
  maxRetries: 2,
  baseDelayMs: 1e3,
  backoff: "exponential",
  shouldRetry: (error) => {
    const msg = error.message;
    return !(msg.includes("400") || msg.includes("401") || msg.includes("Invalid") || msg.includes("timeout") || msg.includes("Timeout"));
  }
};
var COMPLETE_UPLOAD_RETRY_POLICY = {
  maxRetries: 2,
  baseDelayMs: 2e3,
  backoff: "exponential"
};
var PART_FINISH_RETRY_POLICY = {
  maxRetries: 2,
  baseDelayMs: 1e3,
  backoff: "exponential"
};
function buildPartFinishPersistentPolicy(retryTimeoutMs, retryableCodes = PART_FINISH_RETRYABLE_CODES) {
  return {
    timeoutMs: retryTimeoutMs ?? 2 * 60 * 1e3,
    intervalMs: 1e3,
    shouldPersistRetry: (error) => {
      if (retryableCodes.size === 0) {
        return false;
      }
      if ("bizCode" in error && typeof error.bizCode === "number") {
        return retryableCodes.has(error.bizCode);
      }
      return false;
    }
  };
}
var PART_FINISH_RETRYABLE_CODES = /* @__PURE__ */ new Set([40093001]);
var UPLOAD_PREPARE_FALLBACK_CODE = 40093002;

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/routes.js
function messagePath(scope, targetId) {
  return scope === "c2c" ? `/v2/users/${targetId}/messages` : `/v2/groups/${targetId}/messages`;
}
function channelMessagePath(channelId) {
  return `/channels/${channelId}/messages`;
}
function dmMessagePath(guildId) {
  return `/dms/${guildId}/messages`;
}
function mediaUploadPath(scope, targetId) {
  return scope === "c2c" ? `/v2/users/${targetId}/files` : `/v2/groups/${targetId}/files`;
}
function uploadPreparePath(scope, targetId) {
  return scope === "c2c" ? `/v2/users/${targetId}/upload_prepare` : `/v2/groups/${targetId}/upload_prepare`;
}
function uploadPartFinishPath(scope, targetId) {
  return scope === "c2c" ? `/v2/users/${targetId}/upload_part_finish` : `/v2/groups/${targetId}/upload_part_finish`;
}
function uploadCompletePath(scope, targetId) {
  return mediaUploadPath(scope, targetId);
}
function streamMessagePath(openid) {
  return `/v2/users/${openid}/stream_messages`;
}
function gatewayPath() {
  return "/gateway";
}
function interactionPath(interactionId) {
  return `/interactions/${interactionId}`;
}
function getNextMsgSeq(_msgId) {
  const timePart = Date.now() % 1e8;
  const random = Math.floor(Math.random() * 65536);
  return (timePart ^ random) % 65536;
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/media-chunked.js
var UploadDailyLimitExceededError = class extends Error {
  filePath;
  fileSize;
  name = "UploadDailyLimitExceededError";
  constructor(filePath, fileSize, originalMessage) {
    super(originalMessage);
    this.filePath = filePath;
    this.fileSize = fileSize;
  }
};
var DEFAULT_CONCURRENT_PARTS = 1;
var MAX_CONCURRENT_PARTS = 10;
var MAX_PART_FINISH_RETRY_TIMEOUT_MS = 10 * 60 * 1e3;
var PART_UPLOAD_TIMEOUT_MS = 3e5;
var MD5_10M_SIZE = 10002432;
var ChunkedMediaApi = class {
  client;
  tokenManager;
  logger;
  cache;
  sanitize;
  constructor(client, tokenManager, config = {}) {
    this.client = client;
    this.tokenManager = tokenManager;
    this.logger = config.logger;
    this.cache = config.uploadCache;
    this.sanitize = config.sanitizeFileName ?? ((n) => n);
  }
  async uploadChunked(opts) {
    const prefix = opts.logPrefix ?? "[qqbot:chunked-upload]";
    const input = resolveSource(opts.source, opts.fileName);
    const displayName = input.fileName;
    const fileSize = input.size;
    const pathLabel = input.kind === "localPath" ? input.path : "<buffer>";
    this.logger?.info?.(`${prefix} Start: file=${displayName} size=${formatFileSize(fileSize)} type=${opts.fileType}`);
    const hashes = await computeHashes(input);
    this.logger?.debug?.(`${prefix} hashes: md5=${hashes.md5} sha1=${hashes.sha1} md5_10m=${hashes.md5_10m}`);
    if (this.cache) {
      const cached = this.cache.get(hashes.md5, opts.scope, opts.targetId, opts.fileType);
      if (cached) {
        this.logger?.info?.(`${prefix} cache HIT (md5=${hashes.md5.slice(0, 8)}) \u2014 skipping chunked upload`);
        return { file_uuid: "", file_info: cached, ttl: 0 };
      }
    }
    const fileNameForPrepare = opts.fileType === MediaFileType.FILE ? this.sanitize(displayName) : displayName;
    const prepareResp = await this.callUploadPrepare(opts, fileNameForPrepare, fileSize, hashes, pathLabel);
    const { upload_id, parts } = prepareResp;
    const block_size = prepareResp.block_size;
    const maxConcurrent = Math.min(prepareResp.concurrency ? prepareResp.concurrency : DEFAULT_CONCURRENT_PARTS, MAX_CONCURRENT_PARTS);
    const retryTimeoutMs = prepareResp.retry_timeout ? Math.min(prepareResp.retry_timeout * 1e3, MAX_PART_FINISH_RETRY_TIMEOUT_MS) : void 0;
    this.logger?.info?.(`${prefix} prepared: upload_id=${upload_id} block=${formatFileSize(block_size)} parts=${parts.length} concurrency=${maxConcurrent}`);
    let completedParts = 0;
    let uploadedBytes = 0;
    const uploadPart = async (part) => {
      const partIndex = part.index;
      const offset = (partIndex - 1) * block_size;
      const length = Math.min(block_size, fileSize - offset);
      const partBuffer = await readPart(input, offset, length);
      const md5Hex = crypto2.createHash("md5").update(partBuffer).digest("hex");
      this.logger?.debug?.(`${prefix} part ${partIndex}/${parts.length}: ${formatFileSize(length)} offset=${offset} md5=${md5Hex}`);
      await putToPresignedUrl(part.presigned_url, partBuffer, partIndex, parts.length, this.logger, prefix);
      await this.callUploadPartFinish(opts, upload_id, partIndex, length, md5Hex, retryTimeoutMs);
      completedParts++;
      uploadedBytes += length;
      this.logger?.info?.(`${prefix} part ${partIndex}/${parts.length} done (${completedParts}/${parts.length})`);
      opts.onProgress?.({
        completedParts,
        totalParts: parts.length,
        uploadedBytes,
        totalBytes: fileSize
      });
    };
    await runWithConcurrency(parts.map((part) => () => uploadPart(part)), maxConcurrent);
    this.logger?.info?.(`${prefix} all parts uploaded, completing...`);
    const result = await this.callCompleteUpload(opts, upload_id);
    this.logger?.info?.(`${prefix} completed: file_uuid=${result.file_uuid} ttl=${result.ttl}s`);
    if (this.cache && result.file_info && result.ttl > 0) {
      this.cache.set(hashes.md5, opts.scope, opts.targetId, opts.fileType, result.file_info, result.file_uuid, result.ttl);
    }
    return result;
  }
  async callUploadPrepare(opts, fileName, fileSize, hashes, pathLabel) {
    const token = await this.tokenManager.getAccessToken(opts.creds.appId, opts.creds.clientSecret);
    const path5 = uploadPreparePath(opts.scope, opts.targetId);
    try {
      return await this.client.request(token, "POST", path5, {
        file_type: opts.fileType,
        file_name: fileName,
        file_size: fileSize,
        md5: hashes.md5,
        sha1: hashes.sha1,
        md5_10m: hashes.md5_10m
      }, { uploadRequest: true });
    } catch (err) {
      if (err instanceof ApiError && err.bizCode === UPLOAD_PREPARE_FALLBACK_CODE) {
        throw new UploadDailyLimitExceededError(pathLabel, fileSize, err.message);
      }
      throw err;
    }
  }
  async callUploadPartFinish(opts, uploadId, partIndex, blockSize, md5, retryTimeoutMs) {
    const persistentPolicy = buildPartFinishPersistentPolicy(retryTimeoutMs);
    const path5 = uploadPartFinishPath(opts.scope, opts.targetId);
    await withRetry(async () => {
      const token = await this.tokenManager.getAccessToken(opts.creds.appId, opts.creds.clientSecret);
      return this.client.request(token, "POST", path5, {
        upload_id: uploadId,
        part_index: partIndex,
        block_size: blockSize,
        md5
      }, { uploadRequest: true });
    }, PART_FINISH_RETRY_POLICY, persistentPolicy, this.logger);
  }
  async callCompleteUpload(opts, uploadId) {
    const path5 = uploadCompletePath(opts.scope, opts.targetId);
    return withRetry(async () => {
      const token = await this.tokenManager.getAccessToken(opts.creds.appId, opts.creds.clientSecret);
      return this.client.request(token, "POST", path5, { upload_id: uploadId }, { uploadRequest: true });
    }, COMPLETE_UPLOAD_RETRY_POLICY, void 0, this.logger);
  }
};
function resolveSource(source, fileNameOverride) {
  if (source.kind === "localPath") {
    const inferredName = source.path.split(/[/\\]/).pop() || "file";
    return {
      kind: "localPath",
      path: source.path,
      size: source.size,
      fileName: fileNameOverride ?? inferredName
    };
  }
  return {
    kind: "buffer",
    buffer: source.buffer,
    size: source.buffer.length,
    fileName: fileNameOverride ?? source.fileName ?? "file"
  };
}
async function readPart(input, offset, length) {
  if (input.kind === "buffer") {
    return input.buffer.subarray(offset, offset + length);
  }
  const handle = await fs.promises.open(input.path, "r");
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, offset);
    return bytesRead < length ? buf.subarray(0, bytesRead) : buf;
  } finally {
    await handle.close();
  }
}
async function computeHashes(input) {
  if (input.kind === "buffer") {
    const md5 = crypto2.createHash("md5").update(input.buffer).digest("hex");
    const sha1 = crypto2.createHash("sha1").update(input.buffer).digest("hex");
    const md5_10m = input.size > MD5_10M_SIZE ? crypto2.createHash("md5").update(input.buffer.subarray(0, MD5_10M_SIZE)).digest("hex") : md5;
    return { md5, sha1, md5_10m };
  }
  return new Promise((resolve, reject) => {
    const md5 = crypto2.createHash("md5");
    const sha1 = crypto2.createHash("sha1");
    const md5_10m = crypto2.createHash("md5");
    let consumed = 0;
    const needsMd5_10m = input.size > MD5_10M_SIZE;
    const stream = fs.createReadStream(input.path);
    stream.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      md5.update(buf);
      sha1.update(buf);
      if (needsMd5_10m) {
        const remaining = MD5_10M_SIZE - consumed;
        if (remaining > 0) {
          md5_10m.update(remaining >= buf.length ? buf : buf.subarray(0, remaining));
        }
      }
      consumed += buf.length;
    });
    stream.on("end", () => {
      const md5Hex = md5.digest("hex");
      const sha1Hex = sha1.digest("hex");
      resolve({
        md5: md5Hex,
        sha1: sha1Hex,
        md5_10m: needsMd5_10m ? md5_10m.digest("hex") : md5Hex
      });
    });
    stream.on("error", reject);
  });
}
var PART_UPLOAD_MAX_RETRIES = 2;
function putToCOS(presignedUrl, data, signal) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(presignedUrl);
    const req = https.request(parsed, {
      method: "PUT",
      headers: { "Content-Length": String(data.length) },
      signal
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const etag = (res.headers.etag ?? "").replace(/"/g, "");
        const requestId = res.headers["x-cos-request-id"]?.toString() ?? "-";
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          resolve({ status: res.statusCode, etag, requestId });
        } else {
          reject(new Error(`COS PUT failed: ${res.statusCode} ${res.statusMessage ?? ""} - ${Buffer.concat(chunks).toString().slice(0, 120)}`));
        }
      });
      res.on("error", reject);
    });
    req.on("error", (err) => {
      reject(err);
    });
    req.end(data);
  });
}
async function putToPresignedUrl(presignedUrl, data, partIndex, totalParts, logger, prefix) {
  let lastError = null;
  for (let attempt = 0; attempt <= PART_UPLOAD_MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), PART_UPLOAD_TIMEOUT_MS);
    try {
      const startTime = Date.now();
      const { etag, requestId } = await putToCOS(presignedUrl, data, controller.signal);
      const elapsed = Date.now() - startTime;
      logger?.debug?.(`${prefix} PUT part ${partIndex}/${totalParts} OK (${elapsed}ms ETag=${etag} requestId=${requestId})`);
      return;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const code = err.code ?? "none";
      const causeMsg = (() => {
        const c = err instanceof Error ? err.cause : void 0;
        return c instanceof Error ? c.message : "none";
      })();
      if (lastError.name === "AbortError") {
        lastError = new Error(`Part ${partIndex}/${totalParts} upload timeout after ${PART_UPLOAD_TIMEOUT_MS}ms`);
      }
      if (attempt < PART_UPLOAD_MAX_RETRIES) {
        const delay = 1e3 * 2 ** attempt;
        (logger?.warn ?? logger?.error)?.(`${prefix} PUT part ${partIndex}/${totalParts} attempt ${attempt + 1} failed (${lastError.message.slice(0, 120)} code=${code} cause=${causeMsg}), retrying in ${delay}ms`);
        await sleep2(delay);
      } else {
        logger?.error?.(`${prefix} PUT part ${partIndex}/${totalParts} all retries exhausted (code=${code} cause=${causeMsg})`);
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw lastError ?? new Error(`Part ${partIndex}/${totalParts} upload failed`);
}
async function runWithConcurrency(tasks, maxConcurrent) {
  for (let i = 0; i < tasks.length; i += maxConcurrent) {
    const batch = tasks.slice(i, i + maxConcurrent);
    await Promise.all(batch.map((task) => task()));
  }
}
function sleep2(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/media.js
var fs2 = __toESM(require("node:fs"), 1);

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/utils/file-utils.js
var MAX_UPLOAD_SIZE = 20 * 1024 * 1024;
var CHUNKED_UPLOAD_MAX_SIZE = 100 * 1024 * 1024;
var LARGE_FILE_THRESHOLD = 5 * 1024 * 1024;
var MEDIA_FILE_TYPE_INFO = {
  [MediaFileType.IMAGE]: { maxSize: 30 * 1024 * 1024, name: "image" },
  [MediaFileType.VIDEO]: { maxSize: 100 * 1024 * 1024, name: "video" },
  [MediaFileType.VOICE]: { maxSize: 20 * 1024 * 1024, name: "voice" },
  [MediaFileType.FILE]: { maxSize: 100 * 1024 * 1024, name: "file" }
};
function sanitizeFileName(name) {
  if (!name) {
    return "file";
  }
  const cleaned = name.replace(/[\\/:*?"<>|]/g, "_").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return cleaned || "file";
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/media.js
var MAX_BASE64_CHECK_SIZE = Math.ceil(MAX_UPLOAD_SIZE * 1.4);
function formatUploadSize() {
  return formatFileSize(MAX_UPLOAD_SIZE);
}
var MediaApi = class {
  client;
  tokenManager;
  logger;
  cache;
  sanitize;
  constructor(client, tokenManager, config = {}) {
    this.client = client;
    this.tokenManager = tokenManager;
    this.logger = config.logger;
    this.cache = config.uploadCache;
    this.sanitize = config.sanitizeFileName ?? ((n) => n);
  }
  /**
   * Upload media via base64, URL, buffer, or local file path to a C2C or Group target.
   */
  async uploadMedia(scope, targetId, fileType, creds, opts) {
    const sources = [opts.url, opts.fileData, opts.buffer, opts.localPath].filter((v) => v !== void 0);
    if (sources.length === 0) {
      throw new Error(`uploadMedia: one of url/fileData/buffer/localPath is required`);
    }
    if (sources.length > 1) {
      throw new Error(`uploadMedia: url/fileData/buffer/localPath are mutually exclusive (got ${sources.length})`);
    }
    let fileData = opts.fileData;
    if (opts.buffer) {
      fileData = opts.buffer.toString("base64");
    } else if (opts.localPath) {
      const buf = await fs2.promises.readFile(opts.localPath);
      fileData = buf.toString("base64");
    }
    if (fileData && fileData.length > MAX_BASE64_CHECK_SIZE) {
      const sizeMB = (fileData.length / (1024 * 1024)).toFixed(1);
      throw new Error(`fileData too large (${sizeMB}MB decoded); QQ Bot single upload limit is ${formatUploadSize()}`);
    }
    if (fileData && this.cache) {
      const hash = this.cache.computeHash(fileData);
      const cached = this.cache.get(hash, scope, targetId, fileType);
      if (cached) {
        return { file_uuid: "", file_info: cached, ttl: 0 };
      }
    }
    const body = {
      file_type: fileType,
      srv_send_msg: opts.srvSendMsg ?? false
    };
    if (opts.url) {
      body.url = opts.url;
    } else if (fileData) {
      body.file_data = fileData;
    }
    if (fileType === MediaFileType.FILE && opts.fileName) {
      body.file_name = this.sanitize(opts.fileName);
    }
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const path5 = mediaUploadPath(scope, targetId);
    const result = await withRetry(() => this.client.request(token, "POST", path5, body, {
      redactBodyKeys: ["file_data"],
      uploadRequest: true
    }), UPLOAD_RETRY_POLICY, void 0, this.logger);
    if (fileData && result.file_info && result.ttl > 0 && this.cache) {
      const hash = this.cache.computeHash(fileData);
      this.cache.set(hash, scope, targetId, fileType, result.file_info, result.file_uuid, result.ttl);
    }
    return result;
  }
  /**
   * Send a media message (post upload) to a C2C or Group target.
   */
  async sendMediaMessage(scope, targetId, fileInfo, creds, opts) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const msgSeq = opts?.msgId ? getNextMsgSeq(opts.msgId) : 1;
    const path5 = messagePath(scope, targetId);
    return this.client.request(token, "POST", path5, {
      msg_type: 7,
      media: { file_info: fileInfo },
      msg_seq: msgSeq,
      ...opts?.content ? { content: opts.content } : {},
      ...opts?.msgId ? { msg_id: opts.msgId } : {}
    });
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/messages.js
var MessageApi = class {
  client;
  tokenManager;
  markdownSupport;
  logger;
  messageSentHook = null;
  constructor(client, tokenManager, config) {
    this.client = client;
    this.tokenManager = tokenManager;
    this.markdownSupport = config.markdownSupport;
    this.logger = config.logger;
  }
  onMessageSent(callback) {
    this.messageSentHook = callback;
  }
  notifyMessageSent(refIdx, meta) {
    if (this.messageSentHook) {
      try {
        this.messageSentHook(refIdx, meta);
      } catch (err) {
        this.logger?.error?.(`[qqbot:messages] onMessageSent hook error: ${formatErrorMessage(err)}`);
      }
    }
  }
  async sendMessage(scope, targetId, content, creds, opts) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const msgSeq = opts?.msgId ? getNextMsgSeq(opts.msgId) : 1;
    const body = this.buildMessageBody(content, opts?.msgId, msgSeq, opts?.messageReference, opts?.inlineKeyboard);
    const path5 = messagePath(scope, targetId);
    return this.sendAndNotify(creds.appId, token, "POST", path5, body, { text: content });
  }
  async sendProactiveMessage(scope, targetId, content, creds) {
    if (!content?.trim()) {
      throw new Error("Proactive message content must not be empty");
    }
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const body = this.buildProactiveBody(content);
    const path5 = messagePath(scope, targetId);
    return this.sendAndNotify(creds.appId, token, "POST", path5, body, { text: content });
  }
  async sendChannelMessage(opts) {
    const token = await this.tokenManager.getAccessToken(opts.creds.appId, opts.creds.clientSecret);
    return this.client.request(token, "POST", channelMessagePath(opts.channelId), {
      content: opts.content,
      ...opts.msgId ? { msg_id: opts.msgId } : {}
    });
  }
  async sendDmMessage(opts) {
    const token = await this.tokenManager.getAccessToken(opts.creds.appId, opts.creds.clientSecret);
    return this.client.request(token, "POST", dmMessagePath(opts.guildId), {
      content: opts.content,
      ...opts.msgId ? { msg_id: opts.msgId } : {}
    });
  }
  /** Send a typing indicator to a C2C user. */
  async sendInputNotify(opts) {
    const inputSecond = opts.inputSecond ?? 60;
    const token = await this.tokenManager.getAccessToken(opts.creds.appId, opts.creds.clientSecret);
    const msgSeq = opts.msgId ? getNextMsgSeq(opts.msgId) : 1;
    const response = await this.client.request(token, "POST", messagePath("c2c", opts.openid), {
      msg_type: 6,
      input_notify: { input_type: 1, input_second: inputSecond },
      msg_seq: msgSeq,
      ...opts.msgId ? { msg_id: opts.msgId } : {}
    });
    return { refIdx: response.ext_info?.ref_idx };
  }
  async acknowledgeInteraction(interactionId, creds, code = 0, data) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const body = { code };
    if (data)
      body.data = data;
    await this.client.request(token, "PUT", interactionPath(interactionId), body);
  }
  /** Get the WebSocket gateway URL for the bot. */
  async getGatewayUrl(creds) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const data = await this.client.request(token, "GET", gatewayPath());
    return data.url;
  }
  /**
   * Send a C2C stream message chunk (`/v2/users/{openid}/stream_messages`).
   * Only supported for one-to-one chats.
   */
  async sendC2CStreamMessage(creds, openid, req) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const path5 = streamMessagePath(openid);
    const body = {
      input_mode: req.input_mode,
      input_state: req.input_state,
      content_type: req.content_type,
      content_raw: req.content_raw,
      event_id: req.event_id,
      msg_id: req.msg_id,
      msg_seq: req.msg_seq,
      index: req.index
    };
    if (req.stream_msg_id) {
      body.stream_msg_id = req.stream_msg_id;
    }
    return this.client.request(token, "POST", path5, body);
  }
  /**
   * Raw message send — transparently forwards all fields to the QQ Open Platform API.
   *
   * This is the "escape hatch" for any message type not covered by the
   * higher-level helpers. Fields like `msg_type`, `markdown`, `ark`, `embed`,
   * `keyboard`, `media`, `message_reference`, `is_wakeup` etc. are passed through
   * as-is to `/v2/users/{openid}/messages` or `/v2/groups/{group_openid}/messages`.
   *
   * Auto-injects `msg_seq` if not provided.
   */
  async sendRaw(scope, targetId, creds, body) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const path5 = messagePath(scope, targetId);
    if (body.msg_seq === void 0) {
      body.msg_seq = body.msg_id ? getNextMsgSeq(body.msg_id) : 1;
    }
    if (body.msg_type === void 0) {
      if (body.markdown)
        body.msg_type = 2;
      else if (body.ark)
        body.msg_type = 3;
      else if (body.embed)
        body.msg_type = 4;
      else if (body.media)
        body.msg_type = 7;
      else
        body.msg_type = 0;
    }
    const cleaned = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== void 0));
    return this.sendAndNotify(creds.appId, token, "POST", path5, cleaned, { text: cleaned.content ?? cleaned.markdown?.content });
  }
  /**
   * Send a message to a guild text channel.
   * Supports content, keyboard, message_reference, and arbitrary extra fields.
   */
  async sendChannelMessageRaw(channelId, creds, body) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const cleaned = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== void 0));
    return this.client.request(token, "POST", channelMessagePath(channelId), cleaned);
  }
  /**
   * Send a DM (direct message) in a guild.
   */
  async sendDmMessageRaw(guildId, creds, body) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const cleaned = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== void 0));
    return this.client.request(token, "POST", dmMessagePath(guildId), cleaned);
  }
  /**
   * Recall (delete) a message.
   */
  async recallMessage(scope, targetId, messageId, creds) {
    const token = await this.tokenManager.getAccessToken(creds.appId, creds.clientSecret);
    const path5 = `${messagePath(scope, targetId)}/${messageId}`;
    await this.client.request(token, "DELETE", path5);
  }
  async sendAndNotify(_appId, accessToken, method, path5, body, meta) {
    const result = await this.client.request(accessToken, method, path5, body);
    if (result.ext_info?.ref_idx && this.messageSentHook) {
      try {
        this.messageSentHook(result.ext_info.ref_idx, meta);
      } catch (err) {
        this.logger?.error?.(`[qqbot:messages] onMessageSent hook error: ${formatErrorMessage(err)}`);
      }
    }
    return result;
  }
  buildMessageBody(content, msgId, msgSeq, messageReference, inlineKeyboard) {
    const body = this.markdownSupport ? { markdown: { content }, msg_type: 2, msg_seq: msgSeq } : { content, msg_type: 0, msg_seq: msgSeq };
    if (msgId) {
      body.msg_id = msgId;
    }
    if (messageReference && !this.markdownSupport) {
      body.message_reference = { message_id: messageReference };
    }
    if (inlineKeyboard) {
      body.keyboard = inlineKeyboard;
    }
    return body;
  }
  buildProactiveBody(content) {
    return this.markdownSupport ? { markdown: { content }, msg_type: 2 } : { content, msg_type: 0 };
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/api/token.js
var DEFAULT_TOKEN_BASE_URL = "https://bots.qq.com";
var TOKEN_PATH = "/app/getAppAccessToken";
var DEFAULT_TOKEN_TIMEOUT_MS = 1e4;
var FIVE_MINUTES_MS = 5 * 60 * 1e3;
var TokenManager = class {
  cache = /* @__PURE__ */ new Map();
  fetchPromises = /* @__PURE__ */ new Map();
  refreshControllers = /* @__PURE__ */ new Map();
  logger;
  resolveUserAgent;
  baseUrl;
  constructor(config) {
    this.logger = config?.logger;
    const ua = config?.userAgent ?? "qqbot-nodejs/unknown";
    this.resolveUserAgent = typeof ua === "function" ? ua : () => ua;
    this.baseUrl = config?.baseUrl ?? DEFAULT_TOKEN_BASE_URL;
  }
  async getAccessToken(appId, clientSecret) {
    const normalizedId = appId.trim();
    const cached = this.cache.get(normalizedId);
    const refreshAheadMs = cached ? Math.min(FIVE_MINUTES_MS, (cached.expiresAt - Date.now()) / 3) : 0;
    if (cached && Date.now() < cached.expiresAt - refreshAheadMs) {
      return cached.token;
    }
    let pending = this.fetchPromises.get(normalizedId);
    if (pending) {
      this.logger?.debug?.(`[qqbot:token:${normalizedId}] Fetch in progress, reusing promise`);
      return pending;
    }
    pending = (async () => {
      try {
        return await this.doFetchToken(normalizedId, clientSecret);
      } finally {
        this.fetchPromises.delete(normalizedId);
      }
    })();
    this.fetchPromises.set(normalizedId, pending);
    return pending;
  }
  clearCache(appId) {
    if (appId) {
      this.cache.delete(appId.trim());
      this.logger?.debug?.(`[qqbot:token:${appId}] Cache cleared`);
    } else {
      this.cache.clear();
      this.logger?.debug?.(`[token] All caches cleared`);
    }
  }
  getStatus(appId) {
    if (this.fetchPromises.has(appId)) {
      return { status: "refreshing", expiresAt: this.cache.get(appId)?.expiresAt ?? null };
    }
    const cached = this.cache.get(appId);
    if (!cached) {
      return { status: "none", expiresAt: null };
    }
    const remaining = cached.expiresAt - Date.now();
    const isValid = remaining > Math.min(FIVE_MINUTES_MS, remaining / 3);
    return { status: isValid ? "valid" : "expired", expiresAt: cached.expiresAt };
  }
  startBackgroundRefresh(appId, clientSecret, options) {
    if (this.refreshControllers.has(appId)) {
      this.logger?.info?.(`[qqbot:token:${appId}] Background refresh already running`);
      return;
    }
    const { refreshAheadMs = 5 * 60 * 1e3, randomOffsetMs = 30 * 1e3, minRefreshIntervalMs = 60 * 1e3, retryDelayMs = 5 * 1e3 } = options ?? {};
    const controller = new AbortController();
    this.refreshControllers.set(appId, controller);
    const { signal } = controller;
    const loop = async () => {
      this.logger?.info?.(`[qqbot:token:${appId}] Background refresh started`);
      while (!signal.aborted) {
        try {
          await this.getAccessToken(appId, clientSecret);
          const cached = this.cache.get(appId);
          if (cached) {
            const expiresIn = cached.expiresAt - Date.now();
            const randomOffset = Math.random() * randomOffsetMs;
            const refreshIn = Math.max(expiresIn - refreshAheadMs - randomOffset, minRefreshIntervalMs);
            this.logger?.debug?.(`[qqbot:token:${appId}] Next refresh in ${Math.round(refreshIn / 1e3)}s`);
            await this.abortableSleep(refreshIn, signal);
          } else {
            await this.abortableSleep(minRefreshIntervalMs, signal);
          }
        } catch (err) {
          if (signal.aborted) {
            break;
          }
          this.logger?.error?.(`[qqbot:token:${appId}] Background refresh failed: ${formatErrorMessage(err)}`);
          await this.abortableSleep(retryDelayMs, signal);
        }
      }
      if (this.refreshControllers.get(appId) === controller) {
        this.refreshControllers.delete(appId);
      }
      this.logger?.info?.(`[qqbot:token:${appId}] Background refresh stopped`);
    };
    loop().catch((err) => {
      if (this.refreshControllers.get(appId) === controller) {
        this.refreshControllers.delete(appId);
        this.logger?.error?.(`[qqbot:token:${appId}] Background refresh crashed: ${formatErrorMessage(err)}`);
      }
    });
  }
  stopBackgroundRefresh(appId) {
    if (appId) {
      const ctrl = this.refreshControllers.get(appId);
      if (ctrl) {
        ctrl.abort();
        this.refreshControllers.delete(appId);
      }
    } else {
      for (const ctrl of this.refreshControllers.values()) {
        ctrl.abort();
      }
      this.refreshControllers.clear();
    }
  }
  isBackgroundRefreshRunning(appId) {
    if (appId) {
      return this.refreshControllers.has(appId);
    }
    return this.refreshControllers.size > 0;
  }
  async doFetchToken(appId, clientSecret) {
    const url = `${this.baseUrl}${TOKEN_PATH}`;
    this.logger?.debug?.(`[qqbot:token:${appId}] >>> POST ${url}`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TOKEN_TIMEOUT_MS);
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": this.resolveUserAgent()
        },
        body: JSON.stringify({ appId, clientSecret }),
        signal: controller.signal
      });
    } catch (err) {
      this.logger?.error?.(`[qqbot:token:${appId}] Network error: ${formatErrorMessage(err)}`);
      throw new Error(`Network error getting access_token: ${formatErrorMessage(err)}`, {
        cause: err
      });
    } finally {
      clearTimeout(timeout);
    }
    const traceId = response.headers.get("x-tps-trace-id") ?? "";
    this.logger?.debug?.(`[qqbot:token:${appId}] <<< ${response.status}${traceId ? ` | TraceId: ${traceId}` : ""}`);
    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      throw new Error(`Token fetch failed: HTTP ${response.status}${errorBody ? ` \u2014 ${errorBody.slice(0, 200)}` : ""}`);
    }
    let data;
    try {
      const rawBody = await response.text();
      const logBody = rawBody.replace(/"access_token"\s*:\s*"[^"]+"/g, '"access_token": "***"');
      this.logger?.debug?.(`[qqbot:token:${appId}] <<< Body: ${logBody}`);
      data = JSON.parse(rawBody);
    } catch (err) {
      throw new Error(`Failed to parse access_token response: ${formatErrorMessage(err)}`, {
        cause: err
      });
    }
    if (!data.access_token) {
      throw new Error(`Failed to get access_token: ${JSON.stringify(data)}`);
    }
    const expiresAt = Date.now() + (data.expires_in ?? 7200) * 1e3;
    this.cache.set(appId, { token: data.access_token, expiresAt, appId });
    this.logger?.debug?.(`[qqbot:token:${appId}] Cached, expires at: ${new Date(expiresAt).toISOString()}`);
    return data.access_token;
  }
  abortableSleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason ?? new DOMException("The operation was aborted", "AbortError"));
        return;
      }
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(signal.reason ?? new DOMException("The operation was aborted", "AbortError"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }
};

// node_modules/ws/wrapper.mjs
var import_stream = __toESM(require_stream(), 1);
var import_extension = __toESM(require_extension(), 1);
var import_permessage_deflate = __toESM(require_permessage_deflate(), 1);
var import_receiver = __toESM(require_receiver(), 1);
var import_sender = __toESM(require_sender(), 1);
var import_subprotocol = __toESM(require_subprotocol(), 1);
var import_websocket = __toESM(require_websocket(), 1);
var import_websocket_server = __toESM(require_websocket_server(), 1);
var wrapper_default = import_websocket.default;

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/gateway/codec.js
function decodeGatewayMessageData(data) {
  if (typeof data === "string") {
    return data;
  }
  if (Buffer.isBuffer(data)) {
    return data.toString("utf8");
  }
  if (Array.isArray(data) && data.every((chunk) => Buffer.isBuffer(chunk))) {
    return Buffer.concat(data).toString("utf8");
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(data).toString("utf8");
  }
  if (ArrayBuffer.isView(data)) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
  }
  return "";
}
function readOptionalMessageSceneExt(event) {
  if (!("message_scene" in event)) {
    return void 0;
  }
  const scene = event.message_scene;
  return scene?.ext;
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/gateway/constants.js
var INTENTS = {
  GUILDS: 1 << 0,
  GUILD_MEMBERS: 1 << 1,
  PUBLIC_GUILD_MESSAGES: 1 << 30,
  DIRECT_MESSAGE: 1 << 12,
  GROUP_AND_C2C: 1 << 25,
  /** Button interaction callbacks (INTERACTION_CREATE). */
  INTERACTION: 1 << 26
};
var FULL_INTENTS = INTENTS.GUILDS | INTENTS.GUILD_MEMBERS | INTENTS.PUBLIC_GUILD_MESSAGES | INTENTS.DIRECT_MESSAGE | INTENTS.GROUP_AND_C2C | INTENTS.INTERACTION;
var RECONNECT_DELAYS = [1e3, 2e3, 5e3, 1e4, 3e4, 6e4];
var RATE_LIMIT_DELAY = 6e4;
var MAX_RECONNECT_ATTEMPTS = Number.POSITIVE_INFINITY;
var MAX_QUICK_DISCONNECT_COUNT = 3;
var QUICK_DISCONNECT_THRESHOLD = 5e3;
var INVALID_SESSION_DELAY = 3e3;
var HANDSHAKE_TIMEOUT_MS = 3e4;
var GatewayOp = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  RESUME: 6,
  RECONNECT: 7,
  INVALID_SESSION: 9,
  HELLO: 10,
  HEARTBEAT_ACK: 11
};
var GatewayCloseCode = {
  NORMAL: 1e3,
  AUTH_FAILED: 4004,
  INVALID_SESSION: 4006,
  SEQ_OUT_OF_RANGE: 4007,
  RATE_LIMITED: 4008,
  SESSION_TIMEOUT: 4009,
  SERVER_ERROR_START: 4900,
  SERVER_ERROR_END: 4913,
  INSUFFICIENT_INTENTS: 4914,
  DISALLOWED_INTENTS: 4915
};
var GatewayEvent = {
  READY: "READY",
  RESUMED: "RESUMED",
  // ── Message events ──
  C2C_MESSAGE_CREATE: "C2C_MESSAGE_CREATE",
  AT_MESSAGE_CREATE: "AT_MESSAGE_CREATE",
  DIRECT_MESSAGE_CREATE: "DIRECT_MESSAGE_CREATE",
  GROUP_AT_MESSAGE_CREATE: "GROUP_AT_MESSAGE_CREATE",
  GROUP_MESSAGE_CREATE: "GROUP_MESSAGE_CREATE",
  // ── Interaction ──
  INTERACTION_CREATE: "INTERACTION_CREATE",
  // ── Guild events (P1) ──
  GUILD_CREATE: "GUILD_CREATE",
  GUILD_UPDATE: "GUILD_UPDATE",
  GUILD_DELETE: "GUILD_DELETE",
  GUILD_MEMBER_ADD: "GUILD_MEMBER_ADD",
  GUILD_MEMBER_UPDATE: "GUILD_MEMBER_UPDATE",
  GUILD_MEMBER_REMOVE: "GUILD_MEMBER_REMOVE",
  CHANNEL_CREATE: "CHANNEL_CREATE",
  CHANNEL_UPDATE: "CHANNEL_UPDATE",
  CHANNEL_DELETE: "CHANNEL_DELETE",
  // ── Group/C2C lifecycle events (P1) ──
  GROUP_ADD_ROBOT: "GROUP_ADD_ROBOT",
  GROUP_DEL_ROBOT: "GROUP_DEL_ROBOT",
  GROUP_MSG_REJECT: "GROUP_MSG_REJECT",
  GROUP_MSG_RECEIVE: "GROUP_MSG_RECEIVE",
  FRIEND_ADD: "FRIEND_ADD",
  FRIEND_DEL: "FRIEND_DEL",
  C2C_MSG_REJECT: "C2C_MSG_REJECT",
  C2C_MSG_RECEIVE: "C2C_MSG_RECEIVE",
  // ── Reaction events ──
  MESSAGE_REACTION_ADD: "MESSAGE_REACTION_ADD",
  MESSAGE_REACTION_REMOVE: "MESSAGE_REACTION_REMOVE"
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/gateway/errors.js
var GatewayErrorCode = {
  /** A finite `reconnect.maxAttempts` was exhausted (never raised with the unlimited default). */
  RETRY_EXHAUSTED: "GATEWAY_RETRY_EXHAUSTED",
  /** Non-retryable close (4914 offline/sandbox-only, 4915 banned). Needs operator action. */
  FATAL_CLOSE: "GATEWAY_FATAL_CLOSE"
};
var GatewayError = class extends Error {
  code;
  /** Remote WebSocket close code that caused the failure, when known. */
  closeCode;
  constructor(message, code, closeCode, options) {
    super(message, options);
    this.name = "GatewayError";
    this.code = code;
    this.closeCode = closeCode;
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/gateway/event-dispatcher.js
var REF_INDEX_KEY = "msg_idx";
function parseRefIndices(ext, msgType, msgElements) {
  let refMsgIdx;
  let msgIdx;
  if (Array.isArray(ext)) {
    for (const entry of ext) {
      if (typeof entry !== "string") {
        continue;
      }
      const eq = entry.indexOf("=");
      if (eq < 0) {
        continue;
      }
      const key = entry.slice(0, eq).trim();
      const val = entry.slice(eq + 1).trim();
      if (!val) {
        continue;
      }
      if (key === REF_INDEX_KEY) {
        msgIdx = val;
      } else if (key === "ref_msg_idx") {
        refMsgIdx = val;
      }
    }
  }
  if (msgType === 103 && Array.isArray(msgElements)) {
    for (const el of msgElements) {
      if (el?.msg_idx) {
        refMsgIdx = el.msg_idx;
        break;
      }
    }
  }
  return { refMsgIdx, msgIdx };
}
function dispatchEvent(eventType, data, _accountId, _log) {
  if (eventType === GatewayEvent.READY) {
    const d = data;
    return { action: "ready", data, sessionId: d.session_id };
  }
  if (eventType === GatewayEvent.RESUMED) {
    return { action: "resumed", data };
  }
  if (eventType === GatewayEvent.C2C_MESSAGE_CREATE) {
    const ev = data;
    const refs = parseRefIndices(ev.message_scene?.ext, ev.message_type, ev.msg_elements);
    return {
      action: "message",
      msg: {
        rawEventType: eventType,
        kind: "c2c",
        senderId: ev.author.user_openid,
        content: ev.content,
        messageId: ev.id,
        timestamp: ev.timestamp,
        attachments: ev.attachments,
        refMsgIdx: refs.refMsgIdx,
        msgIdx: refs.msgIdx,
        msgType: ev.message_type,
        messageScene: ev.message_scene,
        msgElements: ev.msg_elements,
        raw: ev
      }
    };
  }
  if (eventType === GatewayEvent.AT_MESSAGE_CREATE) {
    const ev = data;
    const refs = parseRefIndices(readOptionalMessageSceneExt(ev));
    return {
      action: "message",
      msg: {
        rawEventType: eventType,
        kind: "guild",
        senderId: ev.author.id,
        senderName: ev.author.username,
        content: ev.content,
        messageId: ev.id,
        timestamp: ev.timestamp,
        channelId: ev.channel_id,
        guildId: ev.guild_id,
        attachments: ev.attachments,
        refMsgIdx: refs.refMsgIdx,
        msgIdx: refs.msgIdx,
        raw: ev
      }
    };
  }
  if (eventType === GatewayEvent.DIRECT_MESSAGE_CREATE) {
    const ev = data;
    const refs = parseRefIndices(readOptionalMessageSceneExt(ev));
    return {
      action: "message",
      msg: {
        rawEventType: eventType,
        kind: "dm",
        senderId: ev.author.id,
        senderName: ev.author.username,
        content: ev.content,
        messageId: ev.id,
        timestamp: ev.timestamp,
        guildId: ev.guild_id,
        attachments: ev.attachments,
        refMsgIdx: refs.refMsgIdx,
        msgIdx: refs.msgIdx,
        raw: ev
      }
    };
  }
  if (eventType === GatewayEvent.GROUP_AT_MESSAGE_CREATE || eventType === GatewayEvent.GROUP_MESSAGE_CREATE) {
    const ev = data;
    const refs = parseRefIndices(ev.message_scene?.ext, ev.message_type, ev.msg_elements);
    return {
      action: "message",
      msg: {
        rawEventType: eventType,
        kind: "group",
        senderId: ev.author.member_openid,
        senderName: ev.author.username,
        senderIsBot: ev.author.bot,
        content: ev.content,
        messageId: ev.id,
        timestamp: ev.timestamp,
        groupOpenid: ev.group_openid,
        attachments: ev.attachments,
        refMsgIdx: refs.refMsgIdx,
        msgIdx: refs.msgIdx,
        msgType: ev.message_type,
        mentions: ev.mentions,
        messageScene: ev.message_scene,
        msgElements: ev.msg_elements,
        raw: ev
      }
    };
  }
  if (eventType === GatewayEvent.INTERACTION_CREATE) {
    return { action: "interaction", event: data };
  }
  return { action: "raw", type: eventType, data };
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/gateway/reconnect.js
var DEFAULT_RECONNECT_POLICY = {
  maxAttempts: MAX_RECONNECT_ATTEMPTS,
  delays: RECONNECT_DELAYS
};
function resolveReconnectPolicy(policy) {
  const maxAttempts = policy?.maxAttempts ?? DEFAULT_RECONNECT_POLICY.maxAttempts;
  const delays = policy?.delays ?? DEFAULT_RECONNECT_POLICY.delays;
  const isUnlimited = maxAttempts === Number.POSITIVE_INFINITY;
  if (!isUnlimited && (!Number.isInteger(maxAttempts) || maxAttempts < 0)) {
    throw new RangeError(`reconnect.maxAttempts must be a non-negative integer or Infinity, got ${maxAttempts}`);
  }
  if (delays.length === 0 || delays.some((d) => !Number.isFinite(d) || d < 0)) {
    throw new RangeError("reconnect.delays must be a non-empty list of non-negative numbers");
  }
  return { maxAttempts, delays: [...delays] };
}
var ReconnectState = class {
  accountId;
  log;
  attempts = 0;
  lastConnectTime = 0;
  quickDisconnectCount = 0;
  policy;
  constructor(accountId, log, policy) {
    this.accountId = accountId;
    this.log = log;
    this.policy = resolveReconnectPolicy(policy);
  }
  /** Socket opened — starts the quick-disconnect window. Does not reset the budget. */
  onSocketOpen() {
    this.lastConnectTime = Date.now();
  }
  /**
   * Session established (READY / RESUMED) — resets the reconnect budget.
   *
   * Resetting on socket open instead would let "open then immediately kicked"
   * loops (e.g. repeated 4004) retry forever.
   */
  onConnected() {
    this.attempts = 0;
    this.lastConnectTime = Date.now();
  }
  isExhausted() {
    return this.attempts >= this.policy.maxAttempts;
  }
  /** Maximum consecutive attempts allowed by the active policy. */
  get maxAttempts() {
    return this.policy.maxAttempts;
  }
  getNextDelay(customDelay) {
    const { delays } = this.policy;
    const delay = customDelay ?? delays[Math.min(this.attempts, delays.length - 1)];
    this.attempts++;
    this.log?.debug?.(`[${this.accountId}] Reconnecting in ${delay}ms (attempt ${this.attempts})`);
    return delay;
  }
  handleClose(code, isAborted) {
    if (code === GatewayCloseCode.INSUFFICIENT_INTENTS || code === GatewayCloseCode.DISALLOWED_INTENTS) {
      const reason = code === GatewayCloseCode.INSUFFICIENT_INTENTS ? "offline/sandbox-only" : "banned";
      this.log?.error(`[${this.accountId}] Bot is ${reason}. Please contact QQ platform.`);
      return {
        shouldReconnect: false,
        clearSession: false,
        refreshToken: false,
        fatal: true,
        reason
      };
    }
    if (code === GatewayCloseCode.AUTH_FAILED) {
      this.log?.info(`[${this.accountId}] Invalid token (4004), will refresh token and reconnect`);
      return {
        shouldReconnect: !isAborted,
        clearSession: false,
        refreshToken: true,
        fatal: false,
        reason: "invalid token (4004)"
      };
    }
    if (code === GatewayCloseCode.RATE_LIMITED) {
      this.log?.info(`[${this.accountId}] Rate limited (4008), waiting ${RATE_LIMIT_DELAY}ms`);
      return {
        shouldReconnect: !isAborted,
        reconnectDelay: RATE_LIMIT_DELAY,
        clearSession: false,
        refreshToken: false,
        fatal: false,
        reason: "rate limited (4008)"
      };
    }
    if (code === GatewayCloseCode.INVALID_SESSION || code === GatewayCloseCode.SEQ_OUT_OF_RANGE || code === GatewayCloseCode.SESSION_TIMEOUT) {
      const codeDesc = {
        [GatewayCloseCode.INVALID_SESSION]: "session no longer valid",
        [GatewayCloseCode.SEQ_OUT_OF_RANGE]: "invalid seq on resume",
        [GatewayCloseCode.SESSION_TIMEOUT]: "session timed out"
      };
      this.log?.info(`[${this.accountId}] Error ${code} (${codeDesc[code]}), will re-identify`);
      return {
        shouldReconnect: !isAborted,
        clearSession: true,
        refreshToken: true,
        fatal: false,
        reason: codeDesc[code]
      };
    }
    if (code >= GatewayCloseCode.SERVER_ERROR_START && code <= GatewayCloseCode.SERVER_ERROR_END) {
      this.log?.info(`[${this.accountId}] Internal error (${code}), will re-identify`);
      return {
        shouldReconnect: !isAborted,
        clearSession: true,
        refreshToken: true,
        fatal: false,
        reason: `internal error (${code})`
      };
    }
    const connectionDuration = Date.now() - this.lastConnectTime;
    if (connectionDuration < QUICK_DISCONNECT_THRESHOLD && this.lastConnectTime > 0) {
      this.quickDisconnectCount++;
      this.log?.debug?.(`[${this.accountId}] Quick disconnect detected (${connectionDuration}ms), count: ${this.quickDisconnectCount}`);
      if (this.quickDisconnectCount >= MAX_QUICK_DISCONNECT_COUNT) {
        this.log?.error(`[${this.accountId}] Too many quick disconnects. This may indicate a permission issue.`);
        this.quickDisconnectCount = 0;
        return {
          shouldReconnect: !isAborted,
          reconnectDelay: RATE_LIMIT_DELAY,
          clearSession: false,
          refreshToken: false,
          fatal: false,
          reason: "too many quick disconnects"
        };
      }
    } else {
      this.quickDisconnectCount = 0;
    }
    return {
      shouldReconnect: !isAborted,
      clearSession: false,
      refreshToken: false,
      fatal: false,
      reason: `close code ${code}`
    };
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/gateway/gateway-connection.js
var GatewayConnection = class {
  isAborted = false;
  run = null;
  finish = () => {
  };
  currentWs = null;
  heartbeatInterval = null;
  sessionId = null;
  lastSeq = null;
  isConnecting = false;
  reconnectTimer = null;
  shouldRefreshToken = false;
  reconnect;
  opts;
  resolveUserAgent;
  constructor(opts) {
    this.opts = opts;
    this.reconnect = new ReconnectState(opts.account.accountId, opts.log, opts.reconnect);
    const ua = opts.userAgent ?? "qqbot-nodejs/unknown";
    this.resolveUserAgent = typeof ua === "function" ? ua : () => ua;
  }
  /**
   * Start the connection loop.
   *
   * Resolves when `abortSignal` fires. Rejects with a {@link GatewayError} when
   * a finite reconnect budget is exhausted (`RETRY_EXHAUSTED`) or the gateway sends
   * a non-retryable close (`FATAL_CLOSE`). Repeated calls return the same promise.
   */
  start() {
    this.run ??= new Promise((resolve, reject) => {
      const signal = this.opts.abortSignal;
      const onAbort = () => this.finish();
      this.finish = (error) => {
        if (this.isAborted)
          return;
        this.isAborted = true;
        signal.removeEventListener("abort", onAbort);
        this.clearReconnectTimer();
        this.cleanup();
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };
      if (signal.aborted) {
        this.finish();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        this.restoreSession();
      } catch (error) {
        this.finish(toError(error));
        return;
      }
      void this.connect();
    });
    return this.run;
  }
  // ============ Session persistence ============
  restoreSession() {
    const saved = this.opts.session?.load();
    if (saved) {
      this.sessionId = saved.sessionId;
      this.lastSeq = saved.lastSeq;
      this.opts.log?.info?.(`[${this.opts.account.accountId}] Restored session: sessionId=${saved.sessionId}, lastSeq=${saved.lastSeq}`);
    }
  }
  saveCurrentSession() {
    const { session } = this.opts;
    if (!this.sessionId || !session) {
      return;
    }
    const snapshot = { sessionId: this.sessionId, lastSeq: this.lastSeq };
    this.notify("session.save", () => session.save(snapshot));
  }
  resetSession() {
    this.sessionId = null;
    this.lastSeq = null;
    const { session } = this.opts;
    if (session)
      this.notify("session.clear", () => session.clear());
  }
  // ============ Callbacks + cleanup ============
  /** Invoke a user callback without letting sync throws or async rejections escape. */
  notify(name, invoke) {
    const report = (err) => {
      this.opts.log?.error(`[${this.opts.account.accountId}] ${name} handler threw: ${toError(err).message}`);
    };
    try {
      const result = invoke();
      if (isPromiseLike(result))
        Promise.resolve(result).catch(report);
    } catch (err) {
      report(err);
    }
  }
  /** Release the socket and heartbeat. Emits nothing. */
  cleanup() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    const ws = this.currentWs;
    this.currentWs = null;
    this.isConnecting = false;
    if (ws && ws.readyState !== wrapper_default.CLOSED)
      ws.terminate();
  }
  clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
  // ============ Reconnect ============
  /** Schedule the next attempt, or return the terminal error when the budget is spent. */
  planReconnect(customDelay, failure = {}) {
    if (this.reconnect.isExhausted()) {
      const error = new GatewayError(`Max reconnect attempts reached (${this.reconnect.maxAttempts})`, GatewayErrorCode.RETRY_EXHAUSTED, failure.closeCode, { cause: failure.cause });
      this.opts.log?.error(`[${this.opts.account.accountId}] ${error.message}`);
      return error;
    }
    this.clearReconnectTimer();
    const delay = this.reconnect.getNextDelay(customDelay);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
    return null;
  }
  /** Report a disconnect after the reconnect decision is made, then settle if terminal. */
  afterDisconnect(code, reason, terminal) {
    const { onDisconnected } = this.opts;
    if (onDisconnected) {
      const event = { code, reason, willReconnect: terminal === null };
      this.notify("onDisconnected", () => onDisconnected(event));
    }
    if (terminal)
      this.finish(terminal);
  }
  // ============ Connect ============
  async connect() {
    const { log, account } = this.opts;
    if (this.isAborted)
      return;
    if (this.isConnecting) {
      log?.debug?.(`[${account.accountId}] Already connecting, skip`);
      return;
    }
    this.cleanup();
    this.isConnecting = true;
    try {
      if (this.shouldRefreshToken) {
        log?.debug?.(`[${account.accountId}] Refreshing token...`);
        this.opts.clearTokenCache?.();
        this.shouldRefreshToken = false;
      }
      const accessToken = await this.opts.getAccessToken();
      if (this.isAborted)
        return;
      log?.info(`[${account.accountId}] \u2705 Access token obtained`);
      const gatewayUrl = await this.opts.getGatewayUrl(accessToken);
      if (this.isAborted)
        return;
      log?.info(`[${account.accountId}] Connecting to ${gatewayUrl}`);
      this.openSocket(gatewayUrl, accessToken);
    } catch (err) {
      if (this.isAborted)
        return;
      this.isConnecting = false;
      const error = toError(err);
      log?.error(`[${account.accountId}] Connection failed: ${error.message}`);
      const terminal = this.planReconnect(isRateLimitError(error.message) ? RATE_LIMIT_DELAY : void 0, { cause: error });
      const { onError } = this.opts;
      if (onError)
        this.notify("onError", () => onError(error));
      if (terminal)
        this.finish(terminal);
    }
  }
  openSocket(gatewayUrl, accessToken) {
    const { log, account } = this.opts;
    const ws = new wrapper_default(gatewayUrl, {
      headers: { "User-Agent": this.resolveUserAgent() },
      handshakeTimeout: this.opts.handshakeTimeoutMs ?? HANDSHAKE_TIMEOUT_MS
    });
    this.currentWs = ws;
    ws.on("open", () => {
      if (ws !== this.currentWs)
        return;
      log?.info(`[${account.accountId}] WebSocket connected`);
      this.isConnecting = false;
      this.reconnect.onSocketOpen();
    });
    ws.on("message", (data) => {
      if (ws !== this.currentWs)
        return;
      try {
        const payload = JSON.parse(decodeGatewayMessageData(data));
        this.handlePayload(ws, payload, accessToken);
      } catch (err) {
        log?.error(`[${account.accountId}] Message parse error: ${toError(err).message}`);
      }
    });
    ws.on("close", (code, reason) => {
      if (ws !== this.currentWs)
        return;
      const reasonText = reason.toString();
      log?.info(`[${account.accountId}] WebSocket closed: ${code} ${reasonText}`);
      this.isConnecting = false;
      this.handleClose(code, reasonText);
    });
    ws.on("error", (err) => {
      if (ws !== this.currentWs)
        return;
      log?.error(`[${account.accountId}] WebSocket error: ${err.message}`);
      const { onError } = this.opts;
      if (onError)
        this.notify("onError", () => onError(err));
    });
  }
  // ============ Protocol handlers ============
  handlePayload(ws, payload, accessToken) {
    const { op, d, s } = payload;
    if (s) {
      this.lastSeq = s;
      this.saveCurrentSession();
    }
    switch (op) {
      case GatewayOp.HELLO:
        this.handleHello(ws, d, accessToken);
        break;
      case GatewayOp.DISPATCH:
        this.handleDispatch(payload);
        break;
      case GatewayOp.HEARTBEAT_ACK:
        break;
      case GatewayOp.RECONNECT:
        this.handleGatewayReconnect("Gateway requested reconnect");
        break;
      case GatewayOp.INVALID_SESSION:
        if (!d) {
          this.resetSession();
          this.shouldRefreshToken = true;
        }
        this.handleGatewayReconnect("Invalid gateway session", INVALID_SESSION_DELAY);
        break;
    }
  }
  handleDispatch(payload) {
    const { log, account } = this.opts;
    const { d, t } = payload;
    log?.debug?.(`[${account.accountId}] Dispatch event: t=${t} payload=${previewPayload(d)}`);
    const result = dispatchEvent(t ?? "", d, account.accountId, log);
    if (result.action === "ready") {
      this.sessionId = result.sessionId;
      this.reconnect.onConnected();
      this.saveCurrentSession();
      const { onReady } = this.opts;
      if (onReady)
        this.notify("onReady", () => onReady(result.data));
    } else if (result.action === "resumed") {
      this.reconnect.onConnected();
      this.saveCurrentSession();
      const onResumed = this.opts.onResumed ?? this.opts.onReady;
      if (onResumed)
        this.notify("onResumed", () => onResumed(result.data));
    } else if (result.action === "interaction") {
      const { onInteraction, onRawEvent } = this.opts;
      if (onInteraction) {
        this.notify("onInteraction", () => onInteraction(result.event));
      } else if (onRawEvent) {
        this.notify("onRawEvent", () => onRawEvent(t ?? "", d));
      }
    } else if (result.action === "message") {
      this.notify("onMessage", () => this.opts.onMessage(result.msg));
    } else if (result.action === "raw") {
      const { onRawEvent } = this.opts;
      if (onRawEvent)
        this.notify("onRawEvent", () => onRawEvent(result.type, result.data));
    }
  }
  handleHello(ws, d, accessToken) {
    const intents = this.opts.intents ?? FULL_INTENTS;
    if (this.sessionId && this.lastSeq !== null) {
      ws.send(JSON.stringify({
        op: GatewayOp.RESUME,
        d: {
          token: `QQBot ${accessToken}`,
          session_id: this.sessionId,
          seq: this.lastSeq
        }
      }));
    } else {
      ws.send(JSON.stringify({
        op: GatewayOp.IDENTIFY,
        d: {
          token: `QQBot ${accessToken}`,
          intents,
          shard: [0, 1]
        }
      }));
    }
    const interval = d.heartbeat_interval;
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }
    this.heartbeatInterval = setInterval(() => {
      if (ws.readyState === wrapper_default.OPEN) {
        ws.send(JSON.stringify({ op: GatewayOp.HEARTBEAT, d: this.lastSeq }));
      }
    }, interval);
  }
  /** Opcode 7 / 9: drop the socket locally and reconnect. */
  handleGatewayReconnect(reason, customDelay) {
    this.cleanup();
    const terminal = this.planReconnect(customDelay);
    this.afterDisconnect(GatewayCloseCode.NORMAL, reason, terminal);
  }
  handleClose(code, reason) {
    const action = this.reconnect.handleClose(code, this.isAborted);
    if (action.clearSession) {
      this.resetSession();
    }
    if (action.refreshToken) {
      this.shouldRefreshToken = true;
    }
    this.cleanup();
    const terminal = action.shouldReconnect ? this.planReconnect(action.reconnectDelay, { closeCode: code }) : new GatewayError(`Gateway closed (${code}): ${action.reason}`, GatewayErrorCode.FATAL_CLOSE, code);
    this.afterDisconnect(code, reason, terminal);
  }
};
function toError(err) {
  return err instanceof Error ? err : new Error(String(err));
}
function isPromiseLike(value) {
  return typeof value?.then === "function";
}
function isRateLimitError(message) {
  return message.includes("Too many requests") || message.includes("100001");
}
function previewPayload(data) {
  if (data === void 0)
    return "undefined";
  if (data === null)
    return "null";
  try {
    const s = JSON.stringify(data);
    return s === void 0 ? "(non-serializable)" : s;
  } catch {
    return "(non-serializable)";
  }
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/transport/webhook-verify.js
var crypto3 = __toESM(require("node:crypto"), 1);
function deriveSeed(botSecret) {
  let seed = botSecret;
  while (seed.length < 32) {
    seed = seed + seed;
  }
  return Buffer.from(seed.slice(0, 32), "utf-8");
}
function getKeyPair(botSecret) {
  const seed = deriveSeed(botSecret);
  const privateKey = crypto3.createPrivateKey({
    key: Buffer.concat([
      // Ed25519 PKCS8 DER prefix for 32-byte seed
      Buffer.from("302e020100300506032b657004220420", "hex"),
      seed
    ]),
    format: "der",
    type: "pkcs8"
  });
  const publicKey = crypto3.createPublicKey(privateKey);
  return { privateKey, publicKey };
}
function ed25519Sign(botSecret, message) {
  const { privateKey } = getKeyPair(botSecret);
  const signature = crypto3.sign(null, message, privateKey);
  return signature.toString("hex");
}
function verifyWebhookSignature(params) {
  const { body, timestamp, signature, botSecret } = params;
  try {
    const { publicKey } = getKeyPair(botSecret);
    const message = Buffer.concat([
      Buffer.from(timestamp, "utf-8"),
      body
    ]);
    const sigBuffer = Buffer.from(signature, "hex");
    return crypto3.verify(null, message, publicKey, sigBuffer);
  } catch {
    return false;
  }
}
function signValidationResponse(params) {
  const { plainToken, eventTs, botSecret } = params;
  const message = Buffer.from(eventTs + plainToken, "utf-8");
  const signature = ed25519Sign(botSecret, message);
  return {
    plain_token: plainToken,
    signature
  };
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/transport/webhook-server-node.js
var http = __toESM(require("node:http"), 1);
var NodeHttpWebhookServer = class {
  server = null;
  async listen(port, path5, handler) {
    return new Promise((resolve, reject) => {
      const server = http.createServer(async (req, res) => {
        if (req.method !== "POST" || req.url !== path5) {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("Not Found");
          return;
        }
        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", async () => {
          try {
            const body = Buffer.concat(chunks);
            const headers = {};
            for (const [key, value] of Object.entries(req.headers)) {
              headers[key.toLowerCase()] = value;
            }
            const response = await handler({ body, headers });
            res.writeHead(response.status, {
              "Content-Type": "application/json",
              ...response.headers ?? {}
            });
            res.end(response.body);
          } catch (_err) {
            res.writeHead(500, { "Content-Type": "text/plain" });
            res.end("Internal Server Error");
          }
        });
      });
      server.on("error", reject);
      server.listen(port, () => {
        this.server = server;
        resolve();
      });
    });
  }
  close() {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/transport/webhook.js
var OP_DISPATCH = 0;
var OP_HTTP_CALLBACK_ACK = 12;
var OP_VALIDATION = 13;
var WebhookTransport = class {
  opts;
  callbacks;
  log;
  server;
  accountId;
  stopped = false;
  stopResolve = null;
  constructor(opts, callbacks) {
    this.opts = opts;
    this.callbacks = callbacks;
    this.log = opts.log;
    this.server = opts.server ?? new NodeHttpWebhookServer();
    this.accountId = opts.accountId ?? opts.appId;
  }
  async start() {
    const port = this.opts.port ?? 8080;
    const path5 = this.opts.path ?? "/";
    this.log?.info?.(`[webhook] starting on port ${port}, path ${path5}`);
    await this.server.listen(port, path5, (req) => this.handleRequest(req));
    this.log?.info?.(`[webhook] listening on :${port}${path5}`);
    this.callbacks.onReady?.({ transport: "webhook", port, path: path5 });
    if (this.opts.abortSignal) {
      await new Promise((resolve) => {
        if (this.opts.abortSignal.aborted) {
          resolve();
          return;
        }
        this.stopResolve = resolve;
        this.opts.abortSignal.addEventListener("abort", () => this.stop(), { once: true });
      });
    } else {
      await new Promise((resolve) => {
        this.stopResolve = resolve;
      });
    }
  }
  stop() {
    if (this.stopped)
      return;
    this.stopped = true;
    this.server.close();
    this.log?.info?.(`[webhook] stopped`);
    this.stopResolve?.();
  }
  // ============ Request handler ============
  async handleRequest(req) {
    let payload;
    try {
      payload = JSON.parse(req.body.toString("utf-8"));
    } catch {
      this.log?.warn?.(`[webhook] invalid JSON body`);
      return { status: 400, body: JSON.stringify({ error: "invalid json" }) };
    }
    if (payload.op === OP_VALIDATION) {
      return this.handleValidation(payload);
    }
    const timestamp = getHeader(req.headers, "x-signature-timestamp") ?? "";
    const signature = getHeader(req.headers, "x-signature-ed25519") ?? "";
    if (!timestamp || !signature) {
      this.log?.warn?.(`[webhook] missing signature headers`);
      return { status: 401, body: JSON.stringify({ error: "missing signature" }) };
    }
    const valid = verifyWebhookSignature({
      body: req.body,
      timestamp,
      signature,
      botSecret: this.opts.appSecret
    });
    if (!valid) {
      this.log?.warn?.(`[webhook] signature verification failed`);
      return { status: 401, body: JSON.stringify({ error: "invalid signature" }) };
    }
    if (payload.op === OP_DISPATCH) {
      this.handleDispatch(payload).catch((err) => {
        this.log?.error?.(`[webhook] dispatch error: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
    return {
      status: 200,
      body: JSON.stringify({ op: OP_HTTP_CALLBACK_ACK, d: 0 })
    };
  }
  // ============ Validation handler (op:13) ============
  handleValidation(payload) {
    const d = payload.d;
    if (!d?.plain_token || !d?.event_ts) {
      this.log?.warn?.(`[webhook] validation missing plain_token or event_ts`);
      return { status: 400, body: JSON.stringify({ error: "invalid validation" }) };
    }
    this.log?.info?.(`[webhook] handling callback URL validation`);
    const response = signValidationResponse({
      plainToken: d.plain_token,
      eventTs: d.event_ts,
      botSecret: this.opts.appSecret
    });
    return {
      status: 200,
      body: JSON.stringify(response)
    };
  }
  // ============ Dispatch handler (op:0) ============
  async handleDispatch(payload) {
    const eventType = payload.t ?? "";
    const data = payload.d;
    this.log?.debug?.(`[webhook] dispatch event: t=${eventType} payload=${JSON.stringify(data)}`);
    const result = dispatchEvent(eventType, data, this.accountId, this.log);
    switch (result.action) {
      case "ready":
        this.callbacks.onReady?.(result.data);
        break;
      case "resumed":
        this.callbacks.onResumed?.(result.data);
        break;
      case "message":
        try {
          await this.callbacks.onMessage(result.msg);
        } catch (err) {
          this.callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
        }
        break;
      case "interaction":
        try {
          await this.callbacks.onInteraction?.(result.event);
        } catch (err) {
          this.callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
        }
        break;
      case "ignore":
        break;
    }
  }
};
function getHeader(headers, key) {
  const val = headers[key];
  if (Array.isArray(val))
    return val[0];
  return val;
}

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/utils/upload-cache.js
var crypto4 = __toESM(require("node:crypto"), 1);
var MAX_CACHE_SIZE = 500;
function computeFileHash(data) {
  return crypto4.createHash("md5").update(data).digest("hex");
}
function buildCacheKey(contentHash, scope, targetId, fileType) {
  return `${contentHash}:${scope}:${targetId}:${fileType}`;
}
var UploadCache = class {
  cache = /* @__PURE__ */ new Map();
  logger;
  constructor(options) {
    this.logger = options?.logger;
  }
  computeHash(data) {
    return computeFileHash(data);
  }
  get(contentHash, scope, targetId, fileType) {
    const key = buildCacheKey(contentHash, scope, targetId, fileType);
    const entry = this.cache.get(key);
    if (!entry) {
      return null;
    }
    if (Date.now() >= entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    this.logger?.debug?.(`[upload-cache] HIT key=${key.slice(0, 40)}... uuid=${entry.fileUuid}`);
    return entry.fileInfo;
  }
  set(contentHash, scope, targetId, fileType, fileInfo, fileUuid, ttl) {
    if (this.cache.size >= MAX_CACHE_SIZE) {
      const now = Date.now();
      for (const [k, v] of this.cache) {
        if (now >= v.expiresAt) {
          this.cache.delete(k);
        }
      }
      if (this.cache.size >= MAX_CACHE_SIZE) {
        const keys = Array.from(this.cache.keys());
        for (let i = 0; i < keys.length / 2; i++) {
          this.cache.delete(keys[i]);
        }
      }
    }
    const key = buildCacheKey(contentHash, scope, targetId, fileType);
    const safetyMargin = 60;
    const effectiveTtl = Math.max(ttl - safetyMargin, 10);
    this.cache.set(key, {
      fileInfo,
      fileUuid,
      expiresAt: Date.now() + effectiveTtl * 1e3
    });
    this.logger?.debug?.(`[upload-cache] SET key=${key.slice(0, 40)}... ttl=${effectiveTtl}s uuid=${fileUuid}`);
  }
  stats() {
    return { size: this.cache.size, maxSize: MAX_CACHE_SIZE };
  }
  clear() {
    this.cache.clear();
    this.logger?.debug?.(`[upload-cache] cleared`);
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/streaming.js
var DEFAULT_THROTTLE_MS = 500;
var MIN_THROTTLE_MS = 300;
var MAX_FLUSH_RETRIES = 3;
var RATE_LIMIT_BASE_DELAY_MS = 1e3;
var StreamSession = class {
  api;
  opts;
  throttleMs;
  eventId;
  streamMsgId;
  index = 0;
  /**
   * `msg_seq` for the current stream session. QQ open platform expects all
   * frames in one stream to share the same `msg_seq` (only `index` advances).
   */
  msgSeq = null;
  lastFlushAt = 0;
  lastSentText = "";
  pendingText = "";
  pendingTimer = null;
  flushInProgress = false;
  flushPromise = null;
  isCompleted = false;
  constructor(api, opts) {
    this.api = api;
    this.opts = opts;
    this.throttleMs = Math.max(opts.throttleMs ?? DEFAULT_THROTTLE_MS, MIN_THROTTLE_MS);
    this.eventId = opts.eventId ?? opts.msgId;
  }
  /**
   * Update the current full message text. Will be sent at most once per
   * throttle window.
   */
  async update(fullText) {
    if (this.isCompleted) {
      return;
    }
    this.pendingText = fullText;
    const now = Date.now();
    const elapsed = now - this.lastFlushAt;
    if (this.flushInProgress) {
      return;
    }
    if (elapsed >= this.throttleMs) {
      await this.flush(StreamInputState.GENERATING);
      return;
    }
    if (!this.pendingTimer) {
      const wait = this.throttleMs - elapsed;
      this.pendingTimer = setTimeout(() => {
        this.pendingTimer = null;
        if (!this.isCompleted) {
          this.flush(StreamInputState.GENERATING).catch((err) => {
            this.opts.logger?.error?.(`[qqbot:stream] throttle flush error: ${formatErrorMessage(err)}`);
          });
        }
      }, wait);
    }
  }
  /** Mark the stream as DONE. Sends a final frame with the latest text. */
  async complete() {
    if (this.isCompleted) {
      return void 0;
    }
    this.isCompleted = true;
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    if (this.flushPromise) {
      await this.flushPromise.catch(() => {
      });
    }
    return this.flush(StreamInputState.DONE);
  }
  /** Force-cancel without sending a DONE frame (caller must clean up). */
  cancel() {
    this.isCompleted = true;
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
  }
  // ============ Internal ============
  async flush(state) {
    if (this.flushInProgress) {
      return void 0;
    }
    if (this.pendingText === this.lastSentText && state !== StreamInputState.DONE) {
      return void 0;
    }
    this.flushInProgress = true;
    const promise = this.doFlush(state);
    this.flushPromise = promise;
    return promise;
  }
  async doFlush(state) {
    let flushFailed = false;
    try {
      const text = this.pendingText;
      if (this.msgSeq === null) {
        this.msgSeq = getNextMsgSeq(this.opts.msgId);
      }
      const currentIndex = this.index++;
      const req = {
        input_mode: StreamInputMode.REPLACE,
        input_state: state,
        content_type: StreamContentType.MARKDOWN,
        content_raw: text,
        event_id: this.eventId,
        msg_id: this.opts.msgId,
        msg_seq: this.msgSeq,
        index: currentIndex
      };
      if (this.streamMsgId) {
        req.stream_msg_id = this.streamMsgId;
      }
      const resp = await this.sendWithRetry(req);
      if (resp?.id && !this.streamMsgId) {
        this.streamMsgId = resp.id;
      }
      this.lastSentText = text;
      this.lastFlushAt = Date.now();
      return resp;
    } catch (err) {
      flushFailed = true;
      this.opts.logger?.error?.(`[qqbot:stream] flush failed (state=${state}): ${formatErrorMessage(err)}`);
      throw err;
    } finally {
      this.flushInProgress = false;
      if (!flushFailed && !this.isCompleted && this.pendingText !== this.lastSentText && !this.pendingTimer && state !== StreamInputState.DONE) {
        await this.flush(StreamInputState.GENERATING);
      }
    }
  }
  /**
   * Send a stream message with exponential backoff on rate-limit errors.
   * QQ returns err_code 50002 or HTTP 429 when rate-limited.
   */
  async sendWithRetry(req) {
    for (let attempt = 0; attempt <= MAX_FLUSH_RETRIES; attempt++) {
      try {
        return await this.api.sendC2CStreamMessage(this.opts.creds, this.opts.openid, req);
      } catch (err) {
        if (!this.isRateLimitError(err) || attempt >= MAX_FLUSH_RETRIES) {
          throw err;
        }
        const delay = RATE_LIMIT_BASE_DELAY_MS * Math.pow(2, attempt);
        this.opts.logger?.debug?.(`[qqbot:stream] rate limited, retry ${attempt + 1}/${MAX_FLUSH_RETRIES} after ${delay}ms`);
        await new Promise((r) => setTimeout(r, delay));
        req.index = this.index++;
      }
    }
    return void 0;
  }
  /** Check if an error is a rate-limit error (QQ err_code 50002 or HTTP 429). */
  isRateLimitError(err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("rate limit"))
      return true;
    const code = err?.code ?? err?.err_code;
    if (code === 50002 || code === 429)
      return true;
    return false;
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/QQBot.js
var MsgType = {
  /** Plain text. */
  TEXT: 0,
  /** Markdown. */
  MARKDOWN: 2,
  /** Ark template message. */
  ARK: 3,
  /** Embed message. */
  EMBED: 4,
  /** Rich media (image/video/voice/file). */
  MEDIA: 7
};
var noopLogger = {
  info: () => {
  },
  error: () => {
  },
  warn: () => {
  },
  debug: () => {
  }
};
var QQBot = class {
  // Public protocol primitives — exposed for advanced users.
  tokenManager;
  apiClient;
  messageApi;
  mediaApi;
  chunkedMediaApi;
  opts;
  logger;
  creds;
  account;
  userAgent;
  uploadCache;
  middlewares = [];
  handlers = {
    ready: /* @__PURE__ */ new Set(),
    resumed: /* @__PURE__ */ new Set(),
    disconnected: /* @__PURE__ */ new Set(),
    error: /* @__PURE__ */ new Set(),
    message: /* @__PURE__ */ new Set(),
    interaction: /* @__PURE__ */ new Set(),
    rawEvent: /* @__PURE__ */ new Set()
  };
  gateway = null;
  abortController = null;
  _apiGateway = null;
  constructor(options) {
    if (!options.appId) {
      throw new Error("QQBot: appId is required");
    }
    if (!options.appSecret) {
      throw new Error("QQBot: appSecret is required");
    }
    resolveReconnectPolicy(options.reconnect);
    this.opts = options;
    this.logger = options.logger ?? noopLogger;
    this.userAgent = options.userAgent ?? `qqbot-nodejs/0.1.0 (Node/${process.versions.node})`;
    this.creds = {
      appId: options.appId,
      clientSecret: options.appSecret
    };
    this.account = {
      accountId: options.accountId ?? options.appId,
      appId: options.appId,
      clientSecret: options.appSecret,
      markdownSupport: options.markdownSupport === true
    };
    this.uploadCache = options.uploadCache ?? new UploadCache({ logger: this.logger });
    this.apiClient = new ApiClient({
      logger: this.logger,
      userAgent: this.userAgent,
      baseUrl: options.baseUrl
    });
    this.tokenManager = new TokenManager({
      logger: this.logger,
      userAgent: this.userAgent,
      baseUrl: options.tokenBaseUrl
    });
    this.messageApi = new MessageApi(this.apiClient, this.tokenManager, {
      markdownSupport: options.markdownSupport === true,
      logger: this.logger
    });
    const cacheAdapter = {
      computeHash: (data) => this.uploadCache.computeHash(data),
      get: (hash, scope, targetId, fileType) => this.uploadCache.get(hash, scope, targetId, fileType),
      set: (hash, scope, targetId, fileType, fileInfo, fileUuid, ttl) => this.uploadCache.set(hash, scope, targetId, fileType, fileInfo, fileUuid, ttl)
    };
    this.mediaApi = new MediaApi(this.apiClient, this.tokenManager, {
      logger: this.logger,
      uploadCache: cacheAdapter,
      sanitizeFileName
    });
    this.chunkedMediaApi = new ChunkedMediaApi(this.apiClient, this.tokenManager, {
      logger: this.logger,
      uploadCache: cacheAdapter,
      sanitizeFileName
    });
  }
  // ============ Public getters ============
  /** The QQ Open Platform AppID this bot is bound to. */
  get appId() {
    return this.creds.appId;
  }
  /** The stable account id (defaults to appId). */
  get accountId() {
    return this.account.accountId;
  }
  /**
   * Return a read-only snapshot of the credentials this bot was constructed
   * with. Prefer this over reaching into private fields when you need to
   * call into the raw protocol-layer APIs (`bot.messageApi`, `bot.mediaApi`,
   * ...) that require a `Credentials` argument.
   *
   * The returned object is a shallow copy; mutating it does NOT affect the
   * bot instance.
   */
  getCredentials() {
    return { appId: this.creds.appId, clientSecret: this.creds.clientSecret };
  }
  // ============ Event listeners ============
  on(event, handler) {
    this.handlers[event].add(handler);
    return this;
  }
  off(event, handler) {
    this.handlers[event].delete(handler);
    return this;
  }
  // ============ Middleware ============
  /**
   * Register an inbound middleware. Middlewares run in registration order
   * before the `message` event listeners; calling `ctx.stop()` (or simply
   * not calling `next()`) short-circuits the chain — including the final
   * `message` listener.
   *
   * @example
   * ```ts
   * import { accessPolicy, mentionGate } from "@tencent-connect/qqbot-nodejs";
   * bot.use(accessPolicy({ group: { mode: "allowlist", allow: [...] } }));
   * bot.use(mentionGate());
   * bot.on("message", async (ctx, msg) => {  ... });
   * ```
   */
  use(...middleware) {
    for (const mw of middleware) {
      if (typeof mw !== "function") {
        throw new Error("QQBot.use: middleware must be a function");
      }
      this.middlewares.push(mw);
    }
    return this;
  }
  /** Read the registered middleware chain (for diagnostics). */
  getMiddlewares() {
    return this.middlewares;
  }
  async emit(event, ...args) {
    for (const handler of this.handlers[event]) {
      try {
        await Promise.resolve(handler(...args));
      } catch (err) {
        this.logger.error?.(`[qqbot] handler for "${String(event)}" threw: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  // ============ Lifecycle ============
  /**
   * Start receiving events from QQ Open Platform.
   *
   * - **WebSocket mode** (default): connects to the WS gateway with heartbeat/RESUME.
   * - **Webhook mode**: starts an HTTP server to receive POST callbacks.
   *
   * Resolves when {@link stop} or the abort signal terminates the connection.
   * Rejects when startup fails, or — in WebSocket mode — with a `GatewayError`
   * when a finite `reconnect.maxAttempts` is exhausted (`GATEWAY_RETRY_EXHAUSTED`) or the
   * gateway closes with a non-retryable code (`GATEWAY_FATAL_CLOSE`). Resources
   * are released either way, so the bot can be started again.
   */
  async start(externalSignal) {
    if (this.abortController)
      throw new Error("QQBot: already started");
    const controller = new AbortController();
    this.abortController = controller;
    const onAbort = () => controller.abort();
    if (externalSignal?.aborted) {
      controller.abort();
    } else {
      externalSignal?.addEventListener("abort", onAbort, { once: true });
    }
    try {
      if (controller.signal.aborted)
        return;
      const transportMode = this.opts.transport ?? "websocket";
      if (transportMode === "webhook") {
        await this.startWebhook(controller.signal);
      } else if (transportMode === "websocket") {
        await this.startWebSocket(controller.signal);
      } else {
        await this.startCustomTransport(transportMode, controller.signal);
      }
    } finally {
      externalSignal?.removeEventListener("abort", onAbort);
      if (this.abortController === controller)
        this.releaseRun();
    }
  }
  /**
   * Stop the transport and background refreshers.
   *
   * Ownership is released synchronously, so `start()` may be called again
   * right away; the previous `start()` promise still resolves on its own.
   */
  stop() {
    const controller = this.abortController;
    this.releaseRun();
    controller?.abort();
  }
  releaseRun() {
    this.tokenManager.stopBackgroundRefresh(this.creds.appId);
    this.gateway = null;
    this.abortController = null;
  }
  // ============ Token initialization ============
  /**
   * Initialize token based on the configured prefetch strategy.
   *
   * - `"sync"` (default): awaits the first token fetch, providing fail-fast
   *   semantics so credential errors surface at startup.
   * - `"async"`: fires the token fetch in the background and starts the
   *   background refresher immediately — trades fail-fast for faster startup.
   */
  async initToken(signal) {
    const mode = this.opts.tokenPrefetch ?? "sync";
    if (mode === "sync") {
      await this.tokenManager.getAccessToken(this.creds.appId, this.creds.clientSecret);
    } else {
      this.tokenManager.getAccessToken(this.creds.appId, this.creds.clientSecret).catch((err) => {
        this.logger.error?.(`[qqbot] async token prefetch failed: ${err}`);
        void this.emit("error", err instanceof Error ? err : new Error(String(err)));
      });
    }
    if (!signal.aborted)
      this.tokenManager.startBackgroundRefresh(this.creds.appId, this.creds.clientSecret);
  }
  // ============ Transport: WebSocket ============
  async startWebSocket(signal) {
    await this.initToken(signal);
    if (signal.aborted)
      return;
    this.gateway = new GatewayConnection({
      account: this.account,
      abortSignal: signal,
      log: this.logger,
      userAgent: this.userAgent,
      intents: this.opts.intents,
      reconnect: this.opts.reconnect,
      session: this.opts.sessionPersistence,
      getAccessToken: () => this.tokenManager.getAccessToken(this.creds.appId, this.creds.clientSecret),
      clearTokenCache: () => this.tokenManager.clearCache(this.creds.appId),
      getGatewayUrl: () => this.messageApi.getGatewayUrl(this.creds),
      onReady: (data) => {
        this.logger.info?.(`[qqbot] gateway READY`);
        void this.emit("ready", data);
      },
      onResumed: (data) => {
        this.logger.info?.(`[qqbot] gateway RESUMED`);
        void this.emit("resumed", data);
      },
      onError: (err) => {
        void this.emit("error", err);
      },
      onDisconnected: (event) => {
        void this.emit("disconnected", event);
      },
      onMessage: (raw) => this.handleInboundMessage(raw),
      onInteraction: (event) => {
        const ctx = { bot: this, event, state: {}, receivedAt: Date.now() };
        void this.emit("interaction", ctx, event);
      },
      onRawEvent: (type, data) => {
        const ctx = { bot: this, eventType: type, data, state: {}, receivedAt: Date.now() };
        void this.emit("rawEvent", ctx);
      }
    });
    await this.gateway.start();
  }
  // ============ Transport: Webhook ============
  async startWebhook(signal) {
    await this.initToken(signal);
    if (signal.aborted)
      return;
    const webhook = new WebhookTransport({
      appId: this.creds.appId,
      appSecret: this.creds.clientSecret,
      port: this.opts.webhook?.port,
      path: this.opts.webhook?.path,
      server: this.opts.webhook?.server,
      accountId: this.account.accountId,
      log: this.logger,
      abortSignal: signal
    }, {
      onReady: (data) => {
        this.logger.info?.(`[qqbot] webhook READY`);
        void this.emit("ready", data);
      },
      onResumed: (data) => {
        void this.emit("resumed", data);
      },
      onError: (err) => {
        void this.emit("error", err);
      },
      onMessage: (raw) => this.handleInboundMessage(raw),
      onInteraction: (event) => {
        const ctx = { bot: this, event, state: {}, receivedAt: Date.now() };
        void this.emit("interaction", ctx, event);
      }
    });
    await webhook.start();
  }
  // ============ Transport: custom ============
  async startCustomTransport(transport, signal) {
    const onAbort = () => transport.stop();
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      await transport.start();
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }
  // ============ Shared inbound message handler ============
  async handleInboundMessage(raw) {
    const replyTarget = this.deriveReplyTarget(raw);
    if (!replyTarget) {
      this.logger.debug?.(`[qqbot] inbound message has no reply target \u2014 skipping`);
      return;
    }
    const augmented = { ...raw, replyTarget };
    const ctx = createMiddlewareContext({
      bot: this,
      message: augmented,
      log: this.logger
    });
    const downstream = async () => {
      await this.emit("message", ctx, ctx.message);
    };
    const chain = [...this.middlewares, downstream];
    try {
      await runMiddlewareChain(chain, ctx);
    } catch (err) {
      this.logger.error?.(`[qqbot] middleware chain threw: ${err instanceof Error ? err.message : String(err)}`);
      void this.emit("error", err instanceof Error ? err : new Error(String(err)));
    }
  }
  // ============ Message sending ============
  /**
   * Universal message send — supports all QQ Open Platform message types.
   *
   * This is the most flexible sending method. It accepts the full parameter
   * set of POST `/v2/users/{openid}/messages` or `/v2/groups/{group_openid}/messages`.
   * Use it when the convenience helpers (sendText, sendMarkdown, etc.) don't
   * cover your use case.
   *
   * `msg_type` is auto-detected if not specified:
   * - markdown field present → 2 (Markdown)
   * - ark field present → 3 (Ark)
   * - embed field present → 4 (Embed)
   * - media field present → 7 (Rich media)
   * - otherwise → 0 (Text)
   *
   * @example Send a keyboard message
   * ```ts
   * await bot.send({
   *   target: msg.replyTarget,
   *   msgType: MsgType.MARKDOWN,
   *   markdown: { content: '# Hello' },
   *   keyboard: { content: { rows: [...] } },
   * });
   * ```
   *
   * @example Send a proactive message (no msgId)
   * ```ts
   * await bot.send({
   *   target: { scope: 'c2c', targetId: openid },
   *   content: 'Hello from bot!',
   * });
   * ```
   */
  async send(opts) {
    const body = {};
    if (opts.target.msgId)
      body.msg_id = opts.target.msgId;
    if (opts.msgType !== void 0)
      body.msg_type = opts.msgType;
    if (opts.content !== void 0)
      body.content = opts.content;
    if (opts.markdown)
      body.markdown = opts.markdown;
    if (opts.ark)
      body.ark = opts.ark;
    if (opts.embed)
      body.embed = opts.embed;
    if (opts.media)
      body.media = opts.media;
    if (opts.keyboard)
      body.keyboard = opts.keyboard;
    if (opts.messageReference)
      body.message_reference = opts.messageReference;
    if (opts.extra)
      Object.assign(body, opts.extra);
    return this.messageApi.sendRaw(opts.target.scope, opts.target.targetId, this.creds, body);
  }
  /**
   * Send a text message to a C2C user or group (smart mode).
   *
   * **Difference from `send()`**:
   * - `sendText` auto-selects msg_type based on `markdownSupport` config
   *   (markdown bots automatically send as msg_type=2).
   * - `send()` is explicit mode — you control msg_type directly.
   *
   * When `target.msgId` is present the message is treated as a reply
   * (tied to the inbound message lifecycle); otherwise it is treated as
   * a proactive push.
   */
  async sendText(target, content) {
    if (target.msgId) {
      return this.messageApi.sendMessage(target.scope, target.targetId, content, this.creds, {
        msgId: target.msgId
      });
    }
    return this.messageApi.sendProactiveMessage(target.scope, target.targetId, content, this.creds);
  }
  /** Send a text message with an inline keyboard. */
  async sendTextWithKeyboard(target, content, inlineKeyboard) {
    return this.messageApi.sendMessage(target.scope, target.targetId, content, this.creds, {
      msgId: target.msgId,
      inlineKeyboard
    });
  }
  /**
   * Send a Markdown message (msg_type=2).
   *
   * @example
   * ```ts
   * await bot.sendMarkdown(msg.replyTarget, '# Hello **world**');
   * await bot.sendMarkdown(msg.replyTarget, '# Click below', {
   *   keyboard: { content: { rows: [...] } },
   * });
   * ```
   */
  async sendMarkdown(target, content, opts) {
    return this.send({
      target,
      msgType: MsgType.MARKDOWN,
      markdown: { content },
      keyboard: opts?.keyboard
    });
  }
  /**
   * Recall (delete) a previously sent message.
   *
   * @example
   * ```ts
   * const sent = await bot.sendText(target, 'oops');
   * await bot.recallMessage(target, sent.id);
   * ```
   */
  async recallMessage(target, messageId) {
    return this.messageApi.recallMessage(target.scope, target.targetId, messageId, this.creds);
  }
  /**
   * Send a wakeup/recall message (C2C only, 30-day window).
   *
   * After a user initiates a conversation, the bot can send periodic
   * recall messages within 30 days using `is_wakeup: true`.
   * Platform enforces frequency limits.
   *
   * @example
   * ```ts
   * await bot.sendWakeup({ scope: 'c2c', targetId: openid }, '你有新消息!');
   * ```
   */
  async sendWakeup(target, content) {
    if (target.scope !== "c2c") {
      throw new Error("sendWakeup is only supported for C2C targets");
    }
    return this.send({ target, content, extra: { is_wakeup: true } });
  }
  /**
   * Send a message to a guild text channel.
   *
   * @example
   * ```ts
   * await bot.sendChannelMessage(channelId, '频道消息', { msgId });
   * ```
   */
  async sendChannelMessage(channelId, content, opts) {
    const body = { content };
    if (opts?.msgId)
      body.msg_id = opts.msgId;
    if (opts?.keyboard)
      body.keyboard = opts.keyboard;
    if (opts?.messageReference)
      body.message_reference = { message_id: opts.messageReference };
    return this.messageApi.sendChannelMessageRaw(channelId, this.creds, body);
  }
  /**
   * Send a direct message (DM) in a guild.
   *
   * @example
   * ```ts
   * await bot.sendDmMessage(guildId, '私信内容', { msgId });
   * ```
   */
  async sendDmMessage(guildId, content, opts) {
    const body = { content };
    if (opts?.msgId)
      body.msg_id = opts.msgId;
    return this.messageApi.sendDmMessageRaw(guildId, this.creds, body);
  }
  /** Send a typing indicator (C2C only). */
  async sendTyping(target, durationSec = 30) {
    if (target.scope !== "c2c") {
      throw new Error("sendTyping is only supported for C2C targets");
    }
    return this.messageApi.sendInputNotify({
      openid: target.targetId,
      creds: this.creds,
      msgId: target.msgId,
      inputSecond: durationSec
    });
  }
  /** Acknowledge an INTERACTION_CREATE event. */
  async acknowledgeInteraction(interactionId, code = 0, data) {
    return this.messageApi.acknowledgeInteraction(interactionId, this.creds, code, data);
  }
  // ============ API Gateway ============
  /**
   * Open Platform API Gateway — call any QQ Open Platform REST API with
   * automatic token injection and refresh.
   *
   * This is the "escape hatch" for any API not wrapped by a dedicated method.
   * All requests are authenticated, rate-limit aware, and return structured errors.
   *
   * @example List guilds
   * ```ts
   * const guilds = await bot.api.get('/users/@me/guilds');
   * ```
   *
   * @example Create an announcement
   * ```ts
   * await bot.api.post(`/guilds/${guildId}/announces`, {
   *   message_id: msgId, channel_id: channelId,
   * });
   * ```
   *
   * @example Get a raw access token
   * ```ts
   * const token = await bot.api.getToken();
   * ```
   */
  get api() {
    if (this._apiGateway)
      return this._apiGateway;
    this._apiGateway = {
      get: (path5, query) => this.apiRequest("GET", path5, void 0, query),
      post: (path5, body) => this.apiRequest("POST", path5, body),
      put: (path5, body) => this.apiRequest("PUT", path5, body),
      patch: (path5, body) => this.apiRequest("PATCH", path5, body),
      delete: (path5) => this.apiRequest("DELETE", path5),
      getToken: () => this.tokenManager.getAccessToken(this.creds.appId, this.creds.clientSecret)
    };
    return this._apiGateway;
  }
  async apiRequest(method, path5, body, query) {
    const token = await this.tokenManager.getAccessToken(this.creds.appId, this.creds.clientSecret);
    let fullPath = path5;
    if (query && Object.keys(query).length > 0) {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v !== void 0 && v !== null)
          params.set(k, String(v));
      }
      fullPath = `${path5}?${params.toString()}`;
    }
    return this.apiClient.request(token, method, fullPath, body ?? void 0);
  }
  // ============ Streaming ============
  /**
   * Open a C2C stream session for incremental output.
   *
   * @returns A {@link StreamSession} — call `update(fullText)` repeatedly,
   * then `complete()` when finished.
   */
  openStream(opts) {
    if (opts.target.scope !== "c2c") {
      throw new Error("Streaming is only supported for C2C targets");
    }
    if (!opts.target.msgId) {
      throw new Error("Streaming requires target.msgId from the inbound message");
    }
    const sessionOptions = {
      openid: opts.target.targetId,
      msgId: opts.target.msgId,
      creds: this.creds,
      eventId: opts.eventId,
      throttleMs: opts.throttleMs,
      logger: this.logger
    };
    return new StreamSession(this.messageApi, sessionOptions);
  }
  // ============ Media ============
  /**
   * Upload media (image / voice / video / file) to a target. Automatically
   * dispatches to the chunked-upload path when the source exceeds
   * {@link LARGE_FILE_THRESHOLD} bytes.
   */
  async uploadMedia(opts) {
    const sources = [opts.url, opts.fileData, opts.buffer, opts.localPath].filter((v) => v !== void 0);
    if (sources.length === 0) {
      throw new Error("uploadMedia: one of url/fileData/buffer/localPath is required");
    }
    if (sources.length > 1) {
      throw new Error("uploadMedia: provide exactly one source");
    }
    const size = await this.computeSourceSize(opts);
    const useChunked = size !== null && size >= LARGE_FILE_THRESHOLD;
    const fileName = opts.fileName ?? (opts.localPath ? path.basename(opts.localPath) : void 0) ?? (opts.url ? decodeURIComponent(path.basename(new URL(opts.url).pathname)) || void 0 : void 0);
    if (useChunked && (opts.localPath || opts.buffer)) {
      const source = opts.localPath ? { kind: "localPath", path: opts.localPath, size } : {
        kind: "buffer",
        buffer: opts.buffer,
        fileName
      };
      return this.chunkedMediaApi.uploadChunked({
        scope: opts.target.scope,
        targetId: opts.target.targetId,
        fileType: opts.fileType,
        source,
        creds: this.creds,
        fileName,
        onProgress: opts.onProgress ? (p) => opts.onProgress(p.uploadedBytes, p.totalBytes) : void 0
      });
    }
    return this.mediaApi.uploadMedia(opts.target.scope, opts.target.targetId, opts.fileType, this.creds, {
      url: opts.url,
      fileData: opts.fileData,
      buffer: opts.buffer,
      localPath: opts.localPath,
      srvSendMsg: opts.srvSendMsg,
      fileName
    });
  }
  /**
   * Upload + send a media message to a C2C user or group.
   */
  async sendMedia(opts) {
    const upload = await this.uploadMedia({ ...opts, srvSendMsg: false });
    const message = await this.mediaApi.sendMediaMessage(opts.target.scope, opts.target.targetId, upload.file_info, this.creds, {
      msgId: opts.target.msgId,
      content: opts.content
    });
    return { upload, message };
  }
  /** Convenience: upload + send an image. */
  async sendImage(target, source, opts) {
    return this.sendMedia({
      target,
      fileType: MediaFileType.IMAGE,
      ...source,
      content: opts?.content,
      onProgress: opts?.onProgress
    });
  }
  /** Convenience: upload + send a video. */
  async sendVideo(target, source, opts) {
    return this.sendMedia({
      target,
      fileType: MediaFileType.VIDEO,
      ...source,
      content: opts?.content,
      onProgress: opts?.onProgress
    });
  }
  /** Convenience: upload + send a voice message. */
  async sendVoice(target, source, opts) {
    return this.sendMedia({
      target,
      fileType: MediaFileType.VOICE,
      ...source,
      onProgress: opts?.onProgress
    });
  }
  /** Convenience: upload + send a generic file (for users with file-message permission). */
  async sendFile(target, source, opts) {
    return this.sendMedia({
      target,
      fileType: MediaFileType.FILE,
      ...source,
      fileName: opts?.fileName,
      content: opts?.content,
      onProgress: opts?.onProgress
    });
  }
  // ============ Internal ============
  deriveReplyTarget(raw) {
    if (raw.kind === "c2c") {
      return { scope: "c2c", targetId: raw.senderId, msgId: raw.messageId };
    }
    if (raw.kind === "group" && raw.groupOpenid) {
      return { scope: "group", targetId: raw.groupOpenid, msgId: raw.messageId };
    }
    return null;
  }
  async computeSourceSize(opts) {
    if (opts.buffer) {
      return opts.buffer.length;
    }
    if (opts.localPath) {
      try {
        const stat = await fs3.promises.stat(opts.localPath);
        return stat.size;
      } catch {
        return null;
      }
    }
    if (opts.fileData) {
      return Math.floor(opts.fileData.length * 3 / 4);
    }
    return null;
  }
};

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/utils/reply-limiter.js
var DEFAULT_TTL_MS = 60 * 60 * 1e3;

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/utils/media-tags.js
var VALID_TAGS = ["qqimg", "qqvoice", "qqvideo", "qqfile", "qqmedia"];
var TAG_ALIASES = {
  qq_img: "qqimg",
  qqimage: "qqimg",
  qq_image: "qqimg",
  qqpic: "qqimg",
  qq_pic: "qqimg",
  qqpicture: "qqimg",
  qq_picture: "qqimg",
  qqphoto: "qqimg",
  qq_photo: "qqimg",
  img: "qqimg",
  image: "qqimg",
  pic: "qqimg",
  picture: "qqimg",
  photo: "qqimg",
  qq_voice: "qqvoice",
  qqaudio: "qqvoice",
  qq_audio: "qqvoice",
  voice: "qqvoice",
  audio: "qqvoice",
  qq_video: "qqvideo",
  video: "qqvideo",
  qq_file: "qqfile",
  qqdoc: "qqfile",
  qq_doc: "qqfile",
  file: "qqfile",
  doc: "qqfile",
  document: "qqfile",
  qq_media: "qqmedia",
  media: "qqmedia",
  attachment: "qqmedia",
  attach: "qqmedia",
  qqattachment: "qqmedia",
  qq_attachment: "qqmedia",
  qqsend: "qqmedia",
  qq_send: "qqmedia",
  send: "qqmedia"
};
var ALL_TAG_NAMES = [...VALID_TAGS, ...Object.keys(TAG_ALIASES)];
ALL_TAG_NAMES.sort((a, b) => b.length - a.length);
var TAG_NAME_PATTERN = ALL_TAG_NAMES.join("|");
var LEFT_BRACKET = "(?:[<\uFF1C<]|&lt;)";
var RIGHT_BRACKET = "(?:[>\uFF1E>]|&gt;)";
var SELF_CLOSING_TAG_REGEX = new RegExp("`?" + LEFT_BRACKET + "\\s*(" + TAG_NAME_PATTERN + `)(?:\\s+(?!file|src|path|url)[a-z_-]+\\s*=\\s*["']?[^"'\\s\uFF1C<>\uFF1E>]*?["']?)*\\s+(?:file|src|path|url)\\s*=\\s*["']?([^"'\\s>\uFF1E]+?)["']?(?:\\s+[a-z_-]+\\s*=\\s*["']?[^"'\\s\uFF1C<>\uFF1E>]*?["']?)*\\s*/?\\s*` + RIGHT_BRACKET + "`?", "gi");
var FUZZY_MEDIA_TAG_REGEX = new RegExp("`?" + LEFT_BRACKET + "\\s*(" + TAG_NAME_PATTERN + ")\\s*" + RIGHT_BRACKET + `["']?\\s*([^<\uFF1C<\uFF1E>"'\`]+?)\\s*["']?` + LEFT_BRACKET + "\\s*/?\\s*(?:" + TAG_NAME_PATTERN + ")\\s*" + RIGHT_BRACKET + "`?", "gi");
var MULTILINE_TAG_CLEANUP = new RegExp("(" + LEFT_BRACKET + "\\s*(?:" + TAG_NAME_PATTERN + ")\\s*" + RIGHT_BRACKET + ")([\\s\\S]*?)(" + LEFT_BRACKET + "\\s*/?\\s*(?:" + TAG_NAME_PATTERN + ")\\s*" + RIGHT_BRACKET + ")", "gi");

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/utils/ref-index-store.js
var DEFAULT_TTL_MS2 = 7 * 24 * 60 * 60 * 1e3;

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/utils/session-store.js
var DEFAULT_EXPIRE_MS = 5 * 60 * 1e3;

// node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/utils/text-parsing.js
var MAX_FACE_EXT_BYTES = 64 * 1024;

// src/gateway-watchdog.mjs
var DEFAULT_MAX_MISSED_ACKS = 2;
var DEFAULT_HELLO_TIMEOUT_MS = 3e4;
var GATEWAY_OBSERVER = Symbol("qq.gatewayObserver");
var WATCHDOG_OPTIONS = Symbol("qq.watchdogOptions");
var WATCHDOG_INSTALLED = Symbol("qq.watchdogInstalled");
var WS_OPEN = 1;
function validPositiveInt(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
function installGatewayWatchdog(GatewayConnectionClass, defaults = {}) {
  const proto = GatewayConnectionClass?.prototype;
  if (!proto) throw new Error("GatewayConnection prototype is missing");
  if (proto[WATCHDOG_INSTALLED]) return GatewayConnectionClass;
  for (const method of ["cleanup", "openSocket", "handlePayload", "handleHello", "handleGatewayReconnect"]) {
    if (typeof proto[method] !== "function") {
      throw new Error(`GatewayConnection.${method} is missing`);
    }
  }
  const baseMaxMissedAcks = validPositiveInt(defaults.maxMissedAcks, DEFAULT_MAX_MISSED_ACKS);
  const baseHelloTimeoutMs = validPositiveInt(defaults.helloTimeoutMs, DEFAULT_HELLO_TIMEOUT_MS);
  const states = /* @__PURE__ */ new WeakMap();
  const stateOf = (instance) => {
    let st = states.get(instance);
    if (!st) {
      st = { ws: null, unacked: 0, intervalMs: 0, helloTimer: null, awaitingHello: false, lastHeartbeatSentAt: null };
      states.set(instance, st);
    }
    return st;
  };
  const optionsOf = (instance) => {
    const custom = instance.opts?.log?.[WATCHDOG_OPTIONS];
    return {
      maxMissedAcks: validPositiveInt(custom?.maxMissedAcks, baseMaxMissedAcks),
      helloTimeoutMs: validPositiveInt(custom?.helloTimeoutMs, baseHelloTimeoutMs)
    };
  };
  const notify = (instance, event) => {
    const observer = instance.opts?.log?.[GATEWAY_OBSERVER];
    if (typeof observer !== "function") return;
    try {
      observer(event);
    } catch {
    }
  };
  const clearHelloTimer = (st) => {
    if (st.helloTimer) {
      clearTimeout(st.helloTimer);
      st.helloTimer = null;
    }
  };
  const origCleanup = proto.cleanup;
  const origOpenSocket = proto.openSocket;
  const origHandleHello = proto.handleHello;
  const origHandlePayload = proto.handlePayload;
  proto.cleanup = function cleanup() {
    const st = stateOf(this);
    clearHelloTimer(st);
    st.awaitingHello = false;
    st.ws = null;
    st.unacked = 0;
    st.intervalMs = 0;
    st.lastHeartbeatSentAt = null;
    return origCleanup.call(this);
  };
  proto.openSocket = function openSocket(gatewayUrl, accessToken) {
    const result = origOpenSocket.call(this, gatewayUrl, accessToken);
    const ws = this.currentWs;
    const st = stateOf(this);
    clearHelloTimer(st);
    st.ws = ws || null;
    st.unacked = 0;
    st.intervalMs = 0;
    st.lastHeartbeatSentAt = null;
    st.awaitingHello = Boolean(ws);
    if (ws && typeof ws.on === "function") {
      ws.on("open", () => {
        if (ws !== this.currentWs || this.isAborted || !st.awaitingHello) return;
        const { helloTimeoutMs } = optionsOf(this);
        clearHelloTimer(st);
        st.helloTimer = setTimeout(() => {
          st.helloTimer = null;
          if (ws !== this.currentWs || this.isAborted || !st.awaitingHello) return;
          st.awaitingHello = false;
          notify(this, { kind: "hello_timeout", timeoutMs: helloTimeoutMs });
          this.opts?.log?.warn?.(`[${this.opts?.account?.accountId ?? "qqbot"}] Gateway HELLO timeout after ${helloTimeoutMs}ms, reconnecting`);
          this.handleGatewayReconnect("Gateway HELLO timeout");
        }, helloTimeoutMs);
        st.helloTimer.unref?.();
      });
    }
    return result;
  };
  proto.handleHello = function handleHello(ws, d, accessToken) {
    const interval = d?.heartbeat_interval;
    if (!Number.isInteger(interval) || interval <= 0 || interval > 2147483647) {
      this.handleGatewayReconnect("Invalid heartbeat interval");
      return;
    }
    const st = stateOf(this);
    clearHelloTimer(st);
    st.awaitingHello = false;
    st.ws = ws;
    st.unacked = 0;
    st.lastHeartbeatSentAt = null;
    const resuming = Boolean(this.sessionId && this.lastSeq !== null);
    origHandleHello.call(this, ws, d, accessToken);
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    st.intervalMs = interval;
    notify(this, { kind: "hello", resuming, intervalMs: interval });
    const { maxMissedAcks } = optionsOf(this);
    this.heartbeatInterval = setInterval(() => {
      if (ws !== this.currentWs || this.isAborted) {
        if (this.heartbeatInterval) {
          clearInterval(this.heartbeatInterval);
          this.heartbeatInterval = null;
        }
        return;
      }
      if (st.unacked >= maxMissedAcks) {
        const missedAcks = st.unacked;
        notify(this, { kind: "heartbeat_timeout", missedAcks, intervalMs: interval });
        this.opts?.log?.warn?.(`[${this.opts?.account?.accountId ?? "qqbot"}] Heartbeat ACK timeout (${missedAcks} missed), reconnecting`);
        this.handleGatewayReconnect(`Heartbeat ACK timeout (${missedAcks} missed)`);
        return;
      }
      st.unacked += 1;
      const sentAt = Date.now();
      st.lastHeartbeatSentAt = sentAt;
      notify(this, { kind: "heartbeat_sent", at: sentAt, unacked: st.unacked, intervalMs: interval });
      if (ws.readyState !== WS_OPEN) return;
      const payload = JSON.stringify({ op: 1, d: this.lastSeq });
      const failSend = () => {
        if (ws !== this.currentWs || this.isAborted) return;
        notify(this, { kind: "heartbeat_send_error", intervalMs: interval });
        this.opts?.log?.warn?.(`[${this.opts?.account?.accountId ?? "qqbot"}] Heartbeat send failed, reconnecting`);
        this.handleGatewayReconnect("Heartbeat send failed");
      };
      try {
        ws.send(payload, (err) => {
          if (err) failSend();
        });
      } catch {
        failSend();
      }
    }, interval);
  };
  proto.handlePayload = function handlePayload(ws, payload, accessToken) {
    if (ws === this.currentWs && payload && typeof payload === "object") {
      const st = stateOf(this);
      if (payload.op === 11) {
        const now = Date.now();
        const rttMs = st.lastHeartbeatSentAt !== null ? Math.max(0, now - st.lastHeartbeatSentAt) : null;
        st.unacked = 0;
        notify(this, { kind: "heartbeat_ack", at: now, rttMs });
      } else if (payload.op === 7) {
        notify(this, { kind: "gateway_reconnect" });
      } else if (payload.op === 9) {
        notify(this, { kind: "invalid_session", resumable: Boolean(payload.d) });
      }
    }
    return origHandlePayload.call(this, ws, payload, accessToken);
  };
  proto[WATCHDOG_INSTALLED] = true;
  return GatewayConnectionClass;
}

// src/config.mjs
var BOT_IDS = ["bot1", "bot2", "bot3", "bot4"];
var DEFAULT_LAN_PORT = 18765;
var DEFAULT_LAN_RETENTION_DAYS = 7;
var secretKey = (id) => id === "bot1" ? "qq_app_secret" : "qq_app_secret_" + id.slice(3);
var connectMethod = (id) => id === "bot1" ? "qq/connect" : "qq/connect/" + id.slice(3);
var OWNER_PRIVATE_OPENID = "772942C8F9863DACC365E4C47F32DAE7";
var DEFAULT_LOCKED_PRIVATE_ADMIN_OPENIDS = Object.freeze([OWNER_PRIVATE_OPENID]);

// src/attachments.mjs
var MAX_OUTBOUND_ITEMS = 4;
var MAX_IMAGE_BYTES = 20 * 1024 * 1024;
var MAX_FILE_BYTES = 64 * 1024 * 1024;
var MAX_FILE_NAME_LENGTH = 120;
var IMAGE_EXTENSIONS = [".png", ".jpg", ".webp", ".gif"];
var MEDIA_FILE_EXTENSIONS = [".mp4", ".webm", ".mov", ".mp3", ".wav", ".m4a", ".ogg", ".glb"];
var MEDIA_HASH_RE = /^[a-f0-9]{64}$/;
var HANDOFF_REF_RE = /^handoff:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function fault(code, message) {
  return Object.assign(new Error(message), { code });
}
function sanitizeFileName2(value) {
  if (typeof value !== "string") return "file";
  const cleaned = value.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, MAX_FILE_NAME_LENGTH);
  return !cleaned || cleaned === "." || cleaned === ".." ? "file" : cleaned;
}
function outboundCatalog(raw = {}) {
  const attachments = raw?.attachments;
  if (attachments !== void 0 && !Array.isArray(attachments)) throw fault("INVALID_MEDIA", "\u9644\u4EF6\u6E05\u5355\u683C\u5F0F\u4E0D\u6B63\u786E\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
  const handoffInput = raw?.cindy_handoff_files;
  if (handoffInput !== void 0 && !Array.isArray(handoffInput)) throw fault("INVALID_MEDIA", "\u6587\u4EF6\u4EA4\u63A5\u6E05\u5355\u683C\u5F0F\u4E0D\u6B63\u786E\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
  const media = [];
  for (const hash of attachments || []) {
    if (typeof hash !== "string" || !MEDIA_HASH_RE.test(hash)) throw fault("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u4EA4\u63A5\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    media.push(hash);
  }
  const handoffs = [];
  for (const file of handoffInput || []) handoffs.push(normalizeHandoff(file));
  if (media.length + handoffs.length > MAX_OUTBOUND_ITEMS) throw fault("INVALID_MEDIA", "\u5355\u6B21\u6700\u591A\u53D1\u9001 4 \u4E2A\u56FE\u7247\u6216\u6587\u4EF6\uFF0C\u8BF7\u5206\u6279\u53D1\u9001\u3002");
  return {
    media,
    handoffs,
    count: media.length + handoffs.length,
    identity: [...media.map((hash) => ["media", hash]), ...handoffs.map((file) => ["file", file.sha256, file.name])]
  };
}
function normalizeHandoff(file) {
  if (!file || typeof file !== "object" || typeof file.ref !== "string" || !HANDOFF_REF_RE.test(file.ref)) {
    throw fault("INVALID_MEDIA", "\u6587\u4EF6\u4EA4\u63A5\u5F15\u7528\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u6587\u4EF6\u3002");
  }
  const size = file.size;
  if (!Number.isSafeInteger(size) || size < 1) throw fault("INVALID_MEDIA", "\u6587\u4EF6\u4EA4\u63A5\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
  if (size > MAX_FILE_BYTES) throw fault("MEDIA_TOO_LARGE", "\u5355\u4E2A\u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 64 MiB\u3002");
  const sha2562 = typeof file.sha256 === "string" ? file.sha256.toLowerCase() : "";
  if (!MEDIA_HASH_RE.test(sha2562)) throw fault("INVALID_MEDIA", "\u6587\u4EF6\u6821\u9A8C\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
  return {
    ref: file.ref,
    name: sanitizeFileName2(file.name),
    mimeType: typeof file.mimeType === "string" && file.mimeType.length <= 255 ? file.mimeType : "",
    size,
    sha256: sha2562
  };
}

// src/gateway-diagnostics.mjs
var MAX_RECENT_EVENTS = 20;
var MAX_MAP_KEYS = 32;
var ALLOWLISTED_EVENT_TYPE_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
var ALLOWLISTED_REASON_RE = /^[a-z0-9_]{1,48}$/;
var ALLOWLISTED_ERROR_CODE_RE = /^(E[A-Z0-9_]{2,31}|ERR_[A-Z0-9_]{2,40}|GATEWAY_[A-Z0-9_]{2,31}|UNABLE_TO_VERIFY_[A-Z0-9_]{1,32}|CERT_[A-Z0-9_]{1,32}|DEPTH_ZERO_SELF_SIGNED_CERT)$/;
var KNOWN_CLOSE_REASONS = /* @__PURE__ */ new Map([
  [1e3, "normal_close"],
  [1001, "going_away"],
  [1006, "abnormal_close"],
  [4004, "invalid_token"],
  [4006, "invalid_session"],
  [4007, "seq_out_of_range"],
  [4008, "rate_limited"],
  [4009, "session_timeout"],
  [4914, "insufficient_intents"],
  [4915, "disallowed_intents"]
]);
var VALID_KINDS = /* @__PURE__ */ new Set(["group", "c2c", "guild", "dm"]);
function sanitizeEventType(value) {
  if (typeof value !== "string") return "UNKNOWN";
  const trimmed = value.trim();
  return ALLOWLISTED_EVENT_TYPE_RE.test(trimmed) ? trimmed : "UNKNOWN";
}
function sanitizeReason(value) {
  if (typeof value !== "string") return "unknown";
  const normalized = value.trim().toLowerCase();
  return ALLOWLISTED_REASON_RE.test(normalized) ? normalized : "unknown";
}
function bumpMap(map, key, maxKeys = MAX_MAP_KEYS, delta = 1) {
  if (!map || typeof map !== "object" || !Number.isInteger(delta) || delta <= 0) return;
  if (Object.hasOwn(map, key)) {
    map[key] += delta;
    return;
  }
  if (Object.keys(map).length >= maxKeys) {
    map.OTHER = (map.OTHER || 0) + delta;
    return;
  }
  map[key] = delta;
}
function classifyCloseReason(code, rawReason) {
  if (typeof rawReason === "string") {
    if (/^Heartbeat ACK timeout/i.test(rawReason)) return "heartbeat_ack_timeout";
    if (/^Gateway HELLO timeout/i.test(rawReason)) return "hello_timeout";
    if (rawReason === "Invalid heartbeat interval") return "invalid_heartbeat_interval";
    if (/^Heartbeat send failed/i.test(rawReason)) return "heartbeat_send_failed";
    if (/^Gateway requested reconnect/i.test(rawReason)) return "gateway_requested_reconnect";
    if (/^Invalid gateway session/i.test(rawReason)) return "invalid_gateway_session";
  }
  if (Number.isInteger(code)) {
    if (KNOWN_CLOSE_REASONS.has(code)) return KNOWN_CLOSE_REASONS.get(code);
    if (code >= 4900 && code <= 4913) return "server_internal_error";
    if (code >= 0 && code <= 9999) return "close_code_" + code;
  }
  return "disconnected";
}
function classifyGatewayError(error) {
  const rawCode = typeof error?.code === "string" ? error.code : typeof error?.cause?.code === "string" ? error.cause.code : "";
  const code = ALLOWLISTED_ERROR_CODE_RE.test(rawCode) ? rawCode : void 0;
  const closeCode = Number.isInteger(error?.closeCode) && error.closeCode >= 1e3 && error.closeCode <= 9999 ? error.closeCode : void 0;
  const message = typeof error?.message === "string" ? error.message : "";
  const responseMatch = /Unexpected server response:\s*(\d{3})/.exec(message);
  const parsedHttp = responseMatch ? Number(responseMatch[1]) : void 0;
  const httpStatus = Number.isInteger(error?.httpStatus) && error.httpStatus >= 100 && error.httpStatus <= 599 ? error.httpStatus : Number.isInteger(parsedHttp) && parsedHttp >= 100 && parsedHttp <= 599 ? parsedHttp : void 0;
  const bizCode = Number.isSafeInteger(error?.bizCode) && error.bizCode >= 1 && error.bizCode < 1e10 ? error.bizCode : void 0;
  let reason = "gateway_error";
  if (code === "GATEWAY_FATAL_CLOSE") reason = "fatal_close";
  else if (code === "GATEWAY_RETRY_EXHAUSTED") reason = "retry_exhausted";
  else if (/Opening handshake has timed out/i.test(message)) reason = "handshake_timeout";
  else if (/Too many requests|100001/i.test(message)) reason = "rate_limited";
  else if (httpStatus !== void 0) reason = "http_" + httpStatus;
  else if (code) reason = "socket_error";
  return {
    reason,
    ...code ? { code } : {},
    ...closeCode !== void 0 ? { closeCode } : {},
    ...httpStatus !== void 0 ? { httpStatus } : {},
    ...bizCode !== void 0 ? { bizCode } : {}
  };
}
function emptyCounts() {
  return {
    ready: 0,
    resumed: 0,
    disconnected: 0,
    errors: 0,
    parseErrors: 0,
    heartbeatAcks: 0,
    heartbeatTimeouts: 0,
    helloTimeouts: 0,
    sessionResets: 0,
    inboundForwarded: 0,
    inboundByType: {},
    filteredByReason: {}
  };
}
var GatewayDiagnostics = class {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.heartbeatIntervalMs = null;
    this.lastReadyAt = null;
    this.lastResumedAt = null;
    this.lastDisconnectedAt = null;
    this.lastDisconnectCode = null;
    this.lastDisconnectReason = null;
    this.lastHeartbeatSentAt = null;
    this.lastHeartbeatAckAt = null;
    this.lastHeartbeatRttMs = null;
    this.missedHeartbeatAcks = 0;
    this.lastInboundAt = null;
    this.counts = emptyCounts();
    this.recentEvents = [];
  }
  pushEvent(type, details = {}) {
    const clean2 = { at: this.now(), type };
    if (details && typeof details === "object") {
      for (const [k, v] of Object.entries(details)) {
        if (v !== void 0) clean2[k] = v;
      }
    }
    this.recentEvents.push(clean2);
    if (this.recentEvents.length > MAX_RECENT_EVENTS) {
      this.recentEvents = this.recentEvents.slice(-MAX_RECENT_EVENTS);
    }
  }
  recordConnectStarted(sandbox) {
    this.pushEvent("connect_started", { sandbox: !!sandbox });
  }
  recordWsOpen() {
    this.pushEvent("ws_open");
  }
  recordHello({ resuming, intervalMs } = {}) {
    const validInterval = Number.isFinite(intervalMs) && intervalMs > 0 ? Math.round(intervalMs) : null;
    this.heartbeatIntervalMs = validInterval;
    this.missedHeartbeatAcks = 0;
    this.pushEvent("hello", {
      resuming: !!resuming,
      ...validInterval !== null ? { heartbeatIntervalMs: validInterval } : {}
    });
  }
  recordReady() {
    this.lastReadyAt = this.now();
    this.counts.ready++;
    this.missedHeartbeatAcks = 0;
    this.pushEvent("ready");
  }
  recordResumed() {
    this.lastResumedAt = this.now();
    this.counts.resumed++;
    this.missedHeartbeatAcks = 0;
    this.pushEvent("resumed");
  }
  recordDisconnected(event) {
    const code = Number.isInteger(event?.code) && event.code >= 0 && event.code <= 9999 ? event.code : null;
    const reason = classifyCloseReason(code, event?.reason);
    const willReconnect = typeof event?.willReconnect === "boolean" ? event.willReconnect : void 0;
    this.lastDisconnectedAt = this.now();
    this.lastDisconnectCode = code;
    this.lastDisconnectReason = reason;
    this.counts.disconnected++;
    this.missedHeartbeatAcks = 0;
    this.pushEvent("disconnected", {
      ...code !== null ? { code } : {},
      reason,
      ...willReconnect !== void 0 ? { willReconnect } : {}
    });
  }
  recordError(err) {
    this.counts.errors++;
    this.pushEvent("error", classifyGatewayError(err));
  }
  recordParseError() {
    this.counts.parseErrors++;
    this.pushEvent("parse_error");
  }
  recordHeartbeatSent({ at, unacked } = {}) {
    this.lastHeartbeatSentAt = Number.isFinite(at) ? at : this.now();
    this.missedHeartbeatAcks = Math.max(0, (Number.isInteger(unacked) ? unacked : 1) - 1);
  }
  recordHeartbeatAck({ at, rttMs } = {}) {
    this.lastHeartbeatAckAt = Number.isFinite(at) ? at : this.now();
    this.lastHeartbeatRttMs = Number.isFinite(rttMs) && rttMs >= 0 ? Math.round(rttMs) : null;
    this.missedHeartbeatAcks = 0;
    this.counts.heartbeatAcks++;
  }
  recordHeartbeatTimeout({ missedAcks, intervalMs } = {}) {
    const missed = Number.isInteger(missedAcks) && missedAcks >= 0 ? missedAcks : 0;
    const interval = Number.isFinite(intervalMs) && intervalMs > 0 ? Math.round(intervalMs) : void 0;
    this.counts.heartbeatTimeouts++;
    this.missedHeartbeatAcks = missed;
    this.pushEvent("heartbeat_timeout", {
      missedAcks: missed,
      ...interval !== void 0 ? { intervalMs: interval } : {}
    });
  }
  recordHeartbeatSendError({ intervalMs } = {}) {
    const interval = Number.isFinite(intervalMs) && intervalMs > 0 ? Math.round(intervalMs) : void 0;
    this.counts.errors++;
    this.pushEvent("heartbeat_send_error", {
      ...interval !== void 0 ? { intervalMs: interval } : {}
    });
  }
  recordHelloTimeout({ timeoutMs } = {}) {
    const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.round(timeoutMs) : void 0;
    this.counts.helloTimeouts++;
    this.pushEvent("hello_timeout", {
      ...timeout !== void 0 ? { timeoutMs: timeout } : {}
    });
  }
  recordGatewayReconnect() {
    this.pushEvent("gateway_reconnect");
  }
  recordInvalidSession({ resumable } = {}) {
    if (!resumable) this.counts.sessionResets++;
    this.pushEvent("invalid_session", { resumable: !!resumable });
  }
  recordSessionReset(code) {
    this.counts.sessionResets++;
    this.pushEvent("session_reset", {
      ...Number.isInteger(code) && code >= 0 && code <= 9999 ? { code } : {}
    });
  }
  recordReconnectScheduled({ delayMs, attempt } = {}) {
    this.pushEvent("reconnect_scheduled", {
      ...Number.isFinite(delayMs) && delayMs >= 0 ? { delayMs: Math.round(delayMs) } : {},
      ...Number.isInteger(attempt) && attempt >= 0 ? { attempt } : {}
    });
  }
  recordQuickDisconnect({ durationMs, count } = {}) {
    this.pushEvent("quick_disconnect", {
      ...Number.isFinite(durationMs) && durationMs >= 0 ? { durationMs: Math.round(durationMs) } : {},
      ...Number.isInteger(count) && count >= 0 ? { count } : {}
    });
  }
  recordInboundForwarded(rawEventType) {
    bumpMap(this.counts.inboundByType, sanitizeEventType(rawEventType));
    this.counts.inboundForwarded++;
    this.lastInboundAt = this.now();
  }
  recordInboundFiltered(rawEventType, reason, kind) {
    const type = sanitizeEventType(rawEventType);
    const safeReason = sanitizeReason(reason);
    const validKind = VALID_KINDS.has(kind) ? kind : void 0;
    bumpMap(this.counts.inboundByType, type);
    bumpMap(this.counts.filteredByReason, safeReason);
    this.lastInboundAt = this.now();
    this.pushEvent("message_filtered", {
      rawEventType: type,
      reason: safeReason,
      ...validKind ? { kind: validKind } : {}
    });
  }
  recordRawEvent(rawEventType) {
    const type = sanitizeEventType(rawEventType);
    bumpMap(this.counts.inboundByType, type);
    bumpMap(this.counts.filteredByReason, "raw_event");
    this.pushEvent("raw_event", { rawEventType: type });
  }
  recordSimple(type, details = {}) {
    this.pushEvent(type, details);
  }
  snapshot() {
    return JSON.parse(JSON.stringify({
      heartbeatIntervalMs: this.heartbeatIntervalMs,
      lastReadyAt: this.lastReadyAt,
      lastResumedAt: this.lastResumedAt,
      lastDisconnectedAt: this.lastDisconnectedAt,
      lastDisconnectCode: this.lastDisconnectCode,
      lastDisconnectReason: this.lastDisconnectReason,
      lastHeartbeatSentAt: this.lastHeartbeatSentAt,
      lastHeartbeatAckAt: this.lastHeartbeatAckAt,
      lastHeartbeatRttMs: this.lastHeartbeatRttMs,
      missedHeartbeatAcks: this.missedHeartbeatAcks,
      lastInboundAt: this.lastInboundAt,
      counts: this.counts,
      recentEvents: this.recentEvents
    }));
  }
};

// src/controller.mjs
var TALK_IDLE_MS = 2 * 60 * 60 * 1e3;
var DONE = /* @__PURE__ */ new Set(["replied", "failed", "cancelled", "expired", "no_reply", "uncertain"]);
var STATES = /* @__PURE__ */ new Set([...DONE, "queued", "sending", "waiting", "replying", "reply_rejected", "proactive_sending"]);
function fault2(code, message) {
  return Object.assign(new Error(message), { code });
}

// src/images.mjs
var MAX_IMAGES = 4;
var MAX_IMAGE_BYTES2 = 5 * 1024 * 1024;
var MAX_TOTAL_BYTES = 20 * 1024 * 1024;
var CDN_HOSTS = /* @__PURE__ */ new Set(["multimedia.nt.qq.com.cn", "gchat.qpic.cn", "c2cpicdw.qpic.cn", "p.qpic.cn", "q.qlogo.cn"]);
function imageURL(value) {
  let u;
  try {
    u = new URL(value);
  } catch {
    throw fault2("IMAGE_URL_REJECTED", "\u56FE\u7247\u5730\u5740\u65E0\u6548\u3002");
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port && u.port !== "443" || !CDN_HOSTS.has(u.hostname)) throw fault2("IMAGE_URL_REJECTED", "\u56FE\u7247\u6765\u6E90\u4E0D\u662F\u652F\u6301\u7684 QQ \u56FE\u7247\u670D\u52A1\u3002");
  return u.href;
}
function imageMetadata(attachments) {
  if (!Array.isArray(attachments) || !attachments.length) return [];
  if (attachments.length > MAX_IMAGES) throw fault2("IMAGE_COUNT_LIMIT", "\u6BCF\u6761\u6D88\u606F\u6700\u591A\u652F\u6301 4 \u5F20\u56FE\u7247\u3002");
  return attachments.map((a) => {
    const type = typeof a?.content_type === "string" ? a.content_type.toLowerCase().split(";")[0].trim() : "";
    if (!["image/png", "image/jpeg", "image/webp"].includes(type)) throw fault2("IMAGE_FORMAT_UNSUPPORTED", "\u4EC5\u652F\u6301 PNG\u3001JPEG\u3001WebP \u56FE\u7247\uFF0C\u4E0D\u652F\u6301\u5176\u5B83\u9644\u4EF6\u3002");
    if (typeof a.url !== "string" || a.url.length > 8192) throw fault2("IMAGE_URL_REJECTED", "\u56FE\u7247\u5730\u5740\u65E0\u6548\u3002");
    const url = imageURL(a.url);
    if (Number(a.size) > MAX_IMAGE_BYTES2) throw fault2("IMAGE_TOO_LARGE", "\u5355\u5F20\u56FE\u7247\u4E0D\u80FD\u8D85\u8FC7 5 MiB\u3002");
    return { url };
  });
}
function extension2(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  throw fault2("IMAGE_FORMAT_UNSUPPORTED", "\u4E0B\u8F7D\u7ED3\u679C\u4E0D\u662F PNG\u3001JPEG \u6216 WebP \u56FE\u7247\u3002");
}
async function downloadImages(metadata, fetcher = globalThis.fetch) {
  if (!Array.isArray(metadata) || !metadata.length || metadata.length > MAX_IMAGES) throw fault2("IMAGE_COUNT_LIMIT", "\u56FE\u7247\u6570\u91CF\u65E0\u6548\u3002");
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 22e3);
  let total = 0;
  try {
    const images = [];
    for (const [index, item] of metadata.entries()) {
      let url = imageURL(item.url), response;
      for (let redirects = 0; redirects <= 3; redirects++) {
        response = await fetcher(url, { redirect: "manual", signal: abort.signal, headers: { Accept: "image/png,image/jpeg,image/webp" } });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        await response.body?.cancel();
        const location = response.headers.get("location");
        if (!location || redirects === 3) throw fault2("IMAGE_DOWNLOAD_FAILED", "\u56FE\u7247\u91CD\u5B9A\u5411\u5931\u8D25\u3002");
        url = imageURL(new URL(location, url).href);
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw fault2("IMAGE_DOWNLOAD_FAILED", "QQ \u56FE\u7247\u4E0B\u8F7D\u5931\u8D25\u6216\u5730\u5740\u5DF2\u8FC7\u671F\u3002");
      }
      if (Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES2) {
        await response.body.cancel();
        throw fault2("IMAGE_TOO_LARGE", "\u5355\u5F20\u56FE\u7247\u4E0D\u80FD\u8D85\u8FC7 5 MiB\u3002");
      }
      const reader = response.body.getReader(), chunks = [];
      let size = 0;
      try {
        for (; ; ) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          total += value.byteLength;
          if (size > MAX_IMAGE_BYTES2 || total > MAX_TOTAL_BYTES) {
            await reader.cancel();
            throw fault2("IMAGE_TOO_LARGE", "\u56FE\u7247\u8D85\u51FA\u5927\u5C0F\u9650\u5236\u3002");
          }
          chunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
      }
      const buffer = Buffer.concat(chunks, size), ext = extension2(buffer);
      images.push({ buffer, name: "qq-image-" + (index + 1) + "." + ext });
    }
    return images;
  } catch (error) {
    if (typeof error.code === "string" && /^IMAGE_[A-Z_]+$/.test(error.code)) throw error;
    throw fault2("IMAGE_DOWNLOAD_FAILED", "QQ \u56FE\u7247\u4E0B\u8F7D\u5931\u8D25\uFF0C\u8BF7\u53D1\u9001\u65B0\u7684\u56FE\u7247\u91CD\u8BD5\u3002");
  } finally {
    clearTimeout(timer);
  }
}

// src/delivery-policy.mjs
var rejectedCodes = /* @__PURE__ */ new Set([340069, 40034005, 40034006, 40034008, 40034009, 40034010, 40034011, 40034024, 40034025, 40034026, 40034027, 40034029, 40034100, 40034101, 40034105, 40034106, 40034127, 40034128, 40054002, 40054003]);
var terminalRejectedCodes = /* @__PURE__ */ new Set([40054010]);
function isUrlRejected(error, path5) {
  return error?.name === "ApiError" && error.path === path5 && Number.isInteger(error.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 500 && error.bizCode === 40054010;
}
function rejectedMessage(error, path5) {
  if (error?.name === "ApiError" && error.path === path5 && Number.isInteger(error.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 500) {
    if (rejectedCodes.has(error.bizCode)) return { sent: false, outcome: "rejected", code: "QQ_API_" + error.bizCode };
    if (terminalRejectedCodes.has(error.bizCode)) return { sent: false, outcome: "rejected", code: "QQ_API_" + error.bizCode, terminal: true };
  }
  return { sent: false, outcome: "uncertain", code: "QQ_SEND_UNCERTAIN" };
}

// src/outbound-media.mjs
var import_node_crypto = require("node:crypto");
var HANDOFF_MAX_AGE_MS = 60 * 60 * 1e3;
var CHUNK_BYTES = 64 * 1024;
var HandoffInFlight = class {
  constructor() {
    this.counts = /* @__PURE__ */ new Map();
  }
  add(ref) {
    this.counts.set(ref, (this.counts.get(ref) || 0) + 1);
  }
  delete(ref) {
    const count = this.counts.get(ref);
    if (count === void 0) return;
    if (count <= 1) this.counts.delete(ref);
    else this.counts.set(ref, count - 1);
  }
  has(ref) {
    return this.counts.has(ref);
  }
};
function hostStorage() {
  const call = globalThis.cindy?.host?.call;
  return typeof call === "function" ? (payload) => call("cindy_helper", "storage_request", payload) : null;
}
var sha256 = (buffer) => (0, import_node_crypto.createHash)("sha256").update(buffer).digest("hex");
async function storageValue(call, payload) {
  if (typeof call !== "function") throw fault2("STORAGE_UNSUPPORTED", "\u5F53\u524D Cindy \u5BBF\u4E3B\u4E0D\u652F\u6301\u5B58\u50A8\u8BFB\u53D6\uFF0C\u672A\u53D1\u9001\u56FE\u7247\u6216\u6587\u4EF6\u3002");
  let result;
  try {
    result = await call(payload);
  } catch {
    throw fault2("STORAGE_UNSUPPORTED", "\u5BBF\u4E3B\u5B58\u50A8\u901A\u9053\u4E0D\u53EF\u7528\uFF0C\u672A\u53D1\u9001\u56FE\u7247\u6216\u6587\u4EF6\u3002");
  }
  const text = Array.isArray(result?.content) ? result.content.find((item) => item && item.type === "text")?.text : void 0;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw fault2("STORAGE_UNSUPPORTED", "\u5BBF\u4E3B\u5B58\u50A8\u901A\u9053\u8FD4\u56DE\u5F02\u5E38\uFF0C\u672A\u53D1\u9001\u56FE\u7247\u6216\u6587\u4EF6\u3002");
  }
  if (result.isError === true || value?.ok !== true) {
    const code = typeof value?.errorCode === "string" ? value.errorCode : "";
    if (code === "MEDIA_UNAVAILABLE" || code === "HANDOFF_UNAVAILABLE" || code === "INVALID_REQUEST") {
      throw fault2(
        code === "INVALID_REQUEST" ? "INVALID_MEDIA" : code,
        code === "INVALID_REQUEST" ? "\u56FE\u7247\u6216\u6587\u4EF6\u4EA4\u63A5\u4FE1\u606F\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002" : "\u4EA4\u63A5\u7684\u56FE\u7247\u6216\u6587\u4EF6\u5DF2\u4E0D\u53EF\u8BFB\u53D6\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002"
      );
    }
    if (code === "PERMISSION_DENIED") throw fault2("PERMISSION_DENIED", "Cindy \u672A\u6279\u51C6\u6B64\u673A\u5668\u4EBA\u7684\u5B58\u50A8\u8BFB\u53D6\u6743\u9650\uFF0C\u672A\u53D1\u9001\u3002");
    throw fault2("STORAGE_UNSUPPORTED", "\u5BBF\u4E3B\u5B58\u50A8\u63A5\u53E3\u4E0D\u53EF\u7528\uFF0C\u672A\u53D1\u9001\u56FE\u7247\u6216\u6587\u4EF6\u3002");
  }
  return value;
}
async function readChunks(call, provider, ref, maxBytes, onChunk) {
  const chunks = [];
  let offset = 0, total = null, received = 0;
  for (let guard = 0; guard <= 4096; guard++) {
    const value = await storageValue(call, { op: "call", provider, request: { op: "read", ref, offset } });
    if (total === null) {
      if (!Number.isSafeInteger(value.size) || value.size < 1) throw fault2("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u5185\u5BB9\u4E3A\u7A7A\u6216\u5927\u5C0F\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
      if (value.size > maxBytes) throw fault2("MEDIA_TOO_LARGE", provider === "media" ? "\u56FE\u7247\u6216\u6587\u4EF6\u8D85\u51FA\u5927\u5C0F\u4E0A\u9650\uFF08\u56FE\u7247 20 MiB\u3001\u6587\u4EF6 64 MiB\uFF09\u3002" : "\u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 64 MiB\u3002");
      total = value.size;
    }
    if (typeof value.base64 !== "string" || value.base64 && !/^[A-Za-z0-9+/]+={0,2}$/.test(value.base64)) throw fault2("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u5206\u5757\u5185\u5BB9\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    const chunk = Buffer.from(value.base64, "base64");
    if (chunk.length === 0) throw fault2("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u5206\u5757\u5185\u5BB9\u4E3A\u7A7A\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    if (chunk.length > CHUNK_BYTES) throw fault2("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u5206\u5757\u5927\u5C0F\u5F02\u5E38\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    chunks.push(chunk);
    received += chunk.length;
    if (received > total || received > maxBytes) throw fault2("MEDIA_TOO_LARGE", "\u56FE\u7247\u6216\u6587\u4EF6\u8D85\u51FA\u5927\u5C0F\u4E0A\u9650\uFF0C\u672A\u53D1\u9001\u3002");
    if (typeof onChunk === "function") onChunk();
    const next = value.nextOffset;
    if (next === null || next === void 0) break;
    if (!Number.isSafeInteger(next) || next <= offset || next < offset + chunk.length) throw fault2("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u5206\u5757\u987A\u5E8F\u5F02\u5E38\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    offset = next;
  }
  if (received !== total) throw fault2("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u8BFB\u53D6\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
  return Buffer.concat(chunks, received);
}
async function readMedia(call, hash, onChunk) {
  for (const kind of ["image", "file"]) {
    const extensions = kind === "image" ? IMAGE_EXTENSIONS : MEDIA_FILE_EXTENSIONS;
    const maxBytes = kind === "image" ? MAX_IMAGE_BYTES : MAX_FILE_BYTES;
    for (const extension3 of extensions) {
      const ref = `cindy-media://blobs/${hash}${extension3}`;
      let buffer;
      try {
        buffer = await readChunks(call, "media", ref, maxBytes, onChunk);
      } catch (error) {
        if (error?.code === "MEDIA_UNAVAILABLE") continue;
        throw error;
      }
      const digest = sha256(buffer);
      if (digest !== hash) throw fault2("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u5185\u5BB9\u6821\u9A8C\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
      return { kind, buffer, sha256: digest, fileName: `media-${hash.slice(0, 8)}${extension3}` };
    }
  }
  throw fault2("MEDIA_UNAVAILABLE", "\u4EA4\u63A5\u7684\u56FE\u7247\u6216\u6587\u4EF6\u5DF2\u4E0D\u53EF\u8BFB\u53D6\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
}
async function readHandoff(call, file, onChunk) {
  const buffer = await readChunks(call, "handoff", file.ref, MAX_FILE_BYTES, onChunk);
  const digest = sha256(buffer);
  if (file.sha256 && digest !== file.sha256) throw fault2("INVALID_MEDIA", "\u4EA4\u63A5\u6587\u4EF6\u5185\u5BB9\u6821\u9A8C\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
  return { kind: "file", buffer, sha256: digest, fileName: sanitizeFileName2(file.name), mimeType: file.mimeType || "" };
}
async function readCatalogItems({ catalog, call, notify, visit }) {
  const entries = [
    ...catalog.media.map((hash) => ({ type: "media", hash })),
    ...catalog.handoffs.map((file) => ({ type: "handoff", file }))
  ];
  const results = [];
  for (const [index, entry] of entries.entries()) {
    notify?.({ stage: "read", index, total: entries.length });
    let chunks = 0;
    const onChunk = () => {
      if (++chunks % 8 === 0) notify?.({ stage: "read", index, total: entries.length });
    };
    const source = entry.type === "media" ? await readMedia(call, entry.hash, onChunk) : await readHandoff(call, entry.file, onChunk);
    try {
      results.push(await visit(source, index, entries.length));
    } finally {
      source.buffer = null;
    }
  }
  return results;
}
function uploadError(error) {
  if (error?.name === "UploadDailyLimitExceededError") return fault2("QQ_UPLOAD_DAILY_LIMIT", "QQ \u4ECA\u65E5\u4E0A\u4F20\u989D\u5EA6\u5DF2\u7528\u5B8C\uFF0C\u8BF7\u660E\u5929\u518D\u8BD5\u3002");
  const status = error?.httpStatus;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    const biz = error?.bizCode;
    const code = Number.isSafeInteger(biz) && biz > 0 && biz < 1e10 ? "QQ_API_" + biz : "QQ_HTTP_" + status;
    return fault2(code, "QQ \u62D2\u7EDD\u4E0A\u4F20\u6587\u4EF6\uFF08" + code + "\uFF09\uFF0C\u672A\u53D1\u9001\u3002");
  }
  return fault2("QQ_UPLOAD_FAILED", "QQ \u4E0A\u4F20\u672A\u5B8C\u6210\uFF0C\u6D88\u606F\u672A\u53D1\u9001\uFF1B\u8BF7\u7A0D\u540E\u91CD\u65B0\u53D1\u9001\u3002");
}
async function uploadItem(bot, scope, targetId, item, onProgress) {
  const fileType = item.kind === "image" ? MediaFileType.IMAGE : MediaFileType.FILE;
  let result;
  try {
    result = await bot.uploadMedia({
      target: { scope, targetId },
      fileType,
      buffer: item.buffer,
      fileName: item.fileName,
      srvSendMsg: false,
      ...typeof onProgress === "function" ? { onProgress: () => onProgress() } : {}
    });
  } catch (error) {
    throw uploadError(error);
  }
  if (!result || typeof result.file_info !== "string" || !result.file_info || result.file_info.length > 4096) throw fault2("QQ_UPLOAD_FAILED", "QQ \u4E0A\u4F20\u56DE\u6267\u65E0\u6548\uFF0C\u672A\u53D1\u9001\u3002");
  return result.file_info;
}
async function prepareOutboundMedia({ bot, scope = "group", targetId, groupId, catalog, allowImages, allowFiles, call, notify }) {
  const chatScope = scope === "c2c" ? "c2c" : "group";
  const resolvedTarget = targetId || groupId;
  const imageDisabledCode = chatScope === "c2c" ? "C2C_IMAGE_SEND_DISABLED" : "GROUP_IMAGE_SEND_DISABLED";
  const fileDisabledCode = chatScope === "c2c" ? "C2C_FILE_SEND_DISABLED" : "GROUP_FILE_SEND_DISABLED";
  const entries = [
    ...catalog.media.map((hash) => ({ type: "media", hash })),
    ...catalog.handoffs.map((file) => ({ type: "handoff", file }))
  ];
  const items = [];
  for (const [index, entry] of entries.entries()) {
    notify?.({ stage: "read", index, total: entries.length });
    let chunks = 0;
    const onChunk = () => {
      if (++chunks % 8 === 0) notify?.({ stage: "read", index, total: entries.length });
    };
    const source = entry.type === "media" ? await readMedia(call, entry.hash, onChunk) : await readHandoff(call, entry.file, onChunk);
    if (source.kind === "image" && !allowImages) throw fault2(imageDisabledCode, chatScope === "c2c" ? "\u79C1\u804A\u672A\u5F00\u542F\u56FE\u7247\u53D1\u9001\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u79C1\u804A\u52FE\u9009\u300C\u5141\u8BB8\u79C1\u804A\u53D1\u9001\u56FE\u7247\u300D\u3002" : "\u76EE\u6807\u7FA4\u672A\u5F00\u542F\u56FE\u7247\u53D1\u9001\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u8BE5\u7FA4\u52FE\u9009\u300C\u5141\u8BB8\u53D1\u9001\u56FE\u7247\u300D\u3002");
    if (source.kind === "file" && !allowFiles) throw fault2(fileDisabledCode, chatScope === "c2c" ? "\u79C1\u804A\u672A\u5F00\u542F\u6587\u4EF6/\u6587\u6863\u53D1\u9001\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u79C1\u804A\u52FE\u9009\u300C\u5141\u8BB8\u79C1\u804A\u53D1\u9001\u6587\u4EF6/\u6587\u6863\u300D\u3002" : "\u76EE\u6807\u7FA4\u672A\u5F00\u542F\u6587\u4EF6/\u6587\u6863\u53D1\u9001\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u8BE5\u7FA4\u52FE\u9009\u300C\u5141\u8BB8\u53D1\u9001\u6587\u4EF6/\u6587\u6863\u300D\u3002");
    notify?.({ stage: "upload", index, total: entries.length });
    const fileInfo = await uploadItem(bot, chatScope, resolvedTarget, source, () => notify?.({ stage: "upload", index, total: entries.length }));
    items.push({ kind: source.kind, fileInfo, fileName: source.fileName, bytes: source.buffer.length, sha256: source.sha256 });
    source.buffer = null;
  }
  return { items };
}
async function deleteHandoffCopies(call, refs) {
  if (typeof call !== "function" || !Array.isArray(refs)) return 0;
  const valid = [...new Set(refs.filter((ref) => typeof ref === "string" && HANDOFF_REF_RE.test(ref)))];
  let cleaned = 0;
  for (const ref of valid) {
    try {
      await storageValue(call, { op: "call", provider: "handoff", request: { op: "delete", ref } });
      cleaned++;
    } catch {
    }
  }
  return cleaned;
}
async function sweepHandoffCopies(call, { inflight, now = Date.now(), maxAgeMs = HANDOFF_MAX_AGE_MS } = {}) {
  if (typeof call !== "function") return { swept: 0, unsupported: true };
  let files;
  try {
    const value = await storageValue(call, { op: "call", provider: "handoff", request: { op: "list" } });
    files = Array.isArray(value.files) ? value.files : [];
  } catch {
    return { swept: 0 };
  }
  let swept = 0;
  for (const file of files.slice(0, 512)) {
    if (!file || typeof file.ref !== "string" || !HANDOFF_REF_RE.test(file.ref) || inflight?.has(file.ref)) continue;
    if (!Number.isFinite(file.createdAt) || now - file.createdAt < maxAgeMs) continue;
    try {
      await storageValue(call, { op: "call", provider: "handoff", request: { op: "delete", ref: file.ref } });
      swept++;
    } catch {
    }
  }
  return { swept };
}

// src/qq-client.mjs
var import_node_crypto2 = require("node:crypto");
function createSdkLogger(bridge2, isCurrent) {
  return {
    [GATEWAY_OBSERVER](event) {
      if (!isCurrent() || !event) return;
      switch (event.kind) {
        case "hello":
          bridge2.gateway.recordHello(event);
          bridge2.emitGateway();
          break;
        case "heartbeat_sent":
          bridge2.gateway.recordHeartbeatSent(event);
          break;
        case "heartbeat_ack":
          bridge2.gateway.recordHeartbeatAck(event);
          break;
        case "heartbeat_timeout":
          bridge2.gateway.recordHeartbeatTimeout(event);
          bridge2.emitGateway();
          break;
        case "heartbeat_send_error":
          bridge2.gateway.recordHeartbeatSendError(event);
          bridge2.emitGateway();
          break;
        case "hello_timeout":
          bridge2.gateway.recordHelloTimeout(event);
          bridge2.emitGateway();
          break;
        case "gateway_reconnect":
          bridge2.gateway.recordGatewayReconnect();
          bridge2.emitGateway();
          break;
        case "invalid_session":
          bridge2.gateway.recordInvalidSession(event);
          bridge2.emitGateway();
          break;
      }
    },
    info(msg) {
      if (!isCurrent() || typeof msg !== "string") return;
      if (msg.includes("WebSocket connected")) {
        bridge2.gateway.recordWsOpen();
        bridge2.emitGateway();
      } else if (msg.includes("Invalid token (4004)")) {
        bridge2.gateway.recordSimple("token_invalid", { code: 4004 });
        bridge2.emitGateway();
      } else if (msg.includes("Rate limited (4008)")) {
        bridge2.gateway.recordSimple("rate_limited", { code: 4008 });
        bridge2.emitGateway();
      } else {
        const match = /(?:Error|Internal error) \(?(\d{4})\)?.*will re-identify/.exec(msg);
        if (match) {
          bridge2.gateway.recordSessionReset(Number(match[1]));
          bridge2.emitGateway();
        }
      }
    },
    warn() {
    },
    error(msg) {
      if (!isCurrent() || typeof msg !== "string") return;
      if (msg.includes("Message parse error")) {
        bridge2.gateway.recordParseError();
        bridge2.emitGateway();
      } else if (msg.includes("Max reconnect attempts reached")) {
        bridge2.gateway.recordSimple("retry_exhausted");
        bridge2.emitGateway();
      } else if (msg.includes("Too many quick disconnects")) {
        bridge2.gateway.recordSimple("quick_disconnect_limit");
        bridge2.emitGateway();
      } else if (msg.includes("Bot is offline/sandbox-only")) {
        bridge2.gateway.recordSimple("fatal_close", { reason: "insufficient_intents" });
        bridge2.emitGateway();
      } else if (msg.includes("Bot is banned")) {
        bridge2.gateway.recordSimple("fatal_close", { reason: "disallowed_intents" });
        bridge2.emitGateway();
      } else if (msg.includes("handler threw") || msg.includes("middleware chain threw")) {
        bridge2.gateway.recordSimple("handler_error");
        bridge2.emitGateway();
      } else if (msg.includes("Background refresh failed") || msg.includes("Background refresh crashed")) {
        bridge2.gateway.recordSimple("token_refresh_error");
        bridge2.emitGateway();
      }
    },
    debug(msg) {
      if (!isCurrent() || typeof msg !== "string") return;
      if (msg.includes("inbound message has no reply target")) {
        bridge2.gateway.recordInboundFiltered("UNKNOWN", "no_reply_target");
        bridge2.emitGateway();
        return;
      }
      const reconnectMatch = /Reconnecting in (\d+)ms \(attempt (\d+)\)/.exec(msg);
      if (reconnectMatch) {
        bridge2.gateway.recordReconnectScheduled({ delayMs: Number(reconnectMatch[1]), attempt: Number(reconnectMatch[2]) });
        bridge2.emitGateway();
        return;
      }
      const quickMatch = /Quick disconnect detected \((\d+)ms\), count: (\d+)/.exec(msg);
      if (quickMatch) {
        bridge2.gateway.recordQuickDisconnect({ durationMs: Number(quickMatch[1]), count: Number(quickMatch[2]) });
        bridge2.emitGateway();
      }
    }
  };
}
var GROUP_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
var REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
var MESSAGE_ID_MAX = 512;
var validMessageId = (value) => typeof value === "string" && value.trim().length > 0 && value.length <= MESSAGE_ID_MAX;
var QQ_AT_TAG_RE = /<\/?qqbot-at-[a-z0-9_-]*\b/i;
var cleanMentionName = (value) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 30) : "";
var cleanMentionId = (value) => {
  if (typeof value !== "string" && !(Number.isSafeInteger(value) && value > 0)) return "";
  const id = String(value).trim();
  return GROUP_ID_RE.test(id) ? id : "";
};
function projectMentions(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value.slice(0, 20)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const memberOpenid = cleanMentionId(item.member_openid ?? item.memberOpenid);
    const id = cleanMentionId(item.id);
    const name = cleanMentionName(item.nickname) || cleanMentionName(item.username) || cleanMentionName(item.name);
    if (!memberOpenid && !id && !name) continue;
    out.push({
      ...memberOpenid ? { memberOpenid } : {},
      ...id ? { id } : {},
      ...name ? { name } : {},
      isBot: item.bot === true || item.isBot === true,
      isYou: item.is_you === true || item.isYou === true
    });
  }
  return out;
}
var normalizeMedia = (value, code) => {
  if (value === void 0) return [];
  if (!Array.isArray(value) || value.length > 4) throw fault2(code, "\u9644\u4EF6\u6570\u91CF\u65E0\u6548\uFF0C\u672A\u53D1\u9001\u3002");
  return value.map((item) => {
    if (!item || item.kind !== "image" && item.kind !== "file" || typeof item.fileInfo !== "string" || !item.fileInfo || item.fileInfo.length > 4096 || typeof item.fileName !== "string" || !item.fileName || item.fileName.length > 160 || typeof item.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(item.sha256)) throw fault2(code, "\u9644\u4EF6\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u672A\u53D1\u9001\u3002");
    return { kind: item.kind, fileInfo: item.fileInfo, fileName: item.fileName, sha256: item.sha256 };
  });
};
var sentDescriptor = (kind, result) => ({ kind, messageId: result.id, ...typeof result.timestamp === "string" ? { timestamp: result.timestamp } : {} });
var QQClientBridge = class {
  constructor(makeBot, notify, loadImages = downloadImages, storage, inFlightHandoffRefs) {
    this.makeBot = makeBot;
    this.notify = notify;
    this.loadImages = loadImages;
    this.storage = storage;
    this.client = null;
    this.appId = "";
    this.generation = 0;
    this.sent = /* @__PURE__ */ new Map();
    this.sending = /* @__PURE__ */ new Map();
    this.epoch = null;
    this.inboundImages = /* @__PURE__ */ new Map();
    this.imageTransfer = null;
    this.imageFlight = null;
    this.transferSequence = 0;
    this.inFlightHandoffRefs = inFlightHandoffRefs ?? new HandoffInFlight();
    this.gateway = new GatewayDiagnostics();
    this.lastGatewayAppId = "";
  }
  gatewaySnapshot() {
    return this.gateway.snapshot();
  }
  emitGateway() {
    this.notify("qq/gateway", { epoch: this.epoch, gateway: this.gateway.snapshot() });
  }
  status(state, code = "") {
    this.connectionState = state;
    this.connectionCode = code;
    this.notify("qq/status", { state, ...code ? { code } : {}, epoch: this.epoch });
  }
  disconnect() {
    const old = this.client;
    this.client = null;
    this.appId = "";
    this.generation++;
    this.inboundImages.clear();
    this.imageTransfer = null;
    if (this.gateway) this.gateway.missedHeartbeatAcks = 0;
    old?.stop();
    this.status("idle");
    return { disconnected: true };
  }
  connect(params, secret) {
    this.disconnect();
    if (!/^\d{4,30}$/.test(params.appId) || typeof secret !== "string" || !secret) throw fault2("QQ_SECRET_REQUIRED", "\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u91CC\u4FDD\u5B58 AppID \u548C AppSecret\u3002");
    const generation = this.generation;
    this.epoch = params.epoch;
    this.sandbox = params.sandbox === true;
    this.botId = params.botId || "bot1";
    if (this.lastGatewayAppId && this.lastGatewayAppId !== params.appId) this.gateway = new GatewayDiagnostics();
    this.lastGatewayAppId = params.appId;
    this.gateway.recordConnectStarted(this.sandbox);
    let bot = null;
    const logger = createSdkLogger(this, () => (bot === null || this.client === bot) && generation === this.generation);
    bot = this.makeBot({ appId: params.appId, appSecret: secret, intents: 1 << 25, markdownSupport: false, logger, ...params.sandbox ? { baseUrl: "https://sandbox.api.sgroup.qq.com" } : {} });
    this.client = bot;
    this.appId = params.appId;
    const current = () => this.client === bot && generation === this.generation;
    bot.on("ready", () => {
      if (current()) {
        this.gateway.recordReady();
        this.emitGateway();
        this.status("connected");
      }
    });
    bot.on("resumed", () => {
      if (current()) {
        this.gateway.recordResumed();
        this.emitGateway();
        this.status("connected");
      }
    });
    bot.on("disconnected", (event) => {
      if (current()) {
        this.gateway.recordDisconnected(event);
        this.emitGateway();
        this.status("connecting", "QQ_RECONNECTING");
      }
    });
    bot.on("error", (err) => {
      if (current()) {
        this.gateway.recordError(err);
        this.emitGateway();
        this.status("error", "QQ_CONNECTION_FAILED");
      }
    });
    bot.on("rawEvent", (ctx) => {
      if (current()) {
        this.gateway.recordRawEvent(ctx?.eventType);
        this.emitGateway();
      }
    });
    bot.on("interaction", () => {
      if (current()) {
        this.gateway.recordInboundFiltered("INTERACTION_CREATE", "interaction_ignored");
        this.emitGateway();
      }
    });
    bot.on("message", (_ctx, msg) => {
      if (!current()) return;
      if (!msg || typeof msg !== "object") {
        this.gateway.recordInboundFiltered("UNKNOWN", "malformed_message");
        this.emitGateway();
        return;
      }
      if (msg.senderIsBot) {
        this.gateway.recordInboundFiltered(msg.rawEventType, "sender_is_bot", msg.kind);
        this.emitGateway();
        return;
      }
      const chatType = msg.kind === "c2c" ? "c2c" : msg.kind === "group" ? "group" : "";
      if (!chatType) {
        this.gateway.recordInboundFiltered(msg.rawEventType, "non_group", msg.kind);
        this.emitGateway();
        return;
      }
      if (chatType === "group" && msg.rawEventType !== "GROUP_AT_MESSAGE_CREATE") {
        this.gateway.recordInboundFiltered(msg.rawEventType, "unsupported_event_type", msg.kind);
        this.emitGateway();
        return;
      }
      if (chatType === "c2c" && msg.rawEventType !== "C2C_MESSAGE_CREATE") {
        this.gateway.recordInboundFiltered(msg.rawEventType, "unsupported_event_type", msg.kind);
        this.emitGateway();
        return;
      }
      this.gateway.recordInboundForwarded(msg.rawEventType);
      const hasAttachments = Array.isArray(msg.attachments) && msg.attachments.length > 0;
      const targetId = chatType === "c2c" ? msg.senderId : msg.groupOpenid;
      let images = [], attachmentCode = "";
      if (hasAttachments) {
        try {
          images = imageMetadata(msg.attachments);
        } catch (error) {
          attachmentCode = error.code || "IMAGE_FORMAT_UNSUPPORTED";
        }
      }
      if (images.length && validMessageId(msg.messageId) && [targetId, msg.senderId].every((x) => typeof x === "string" && x.length > 0 && x.length <= 160)) {
        const id = chatType === "group" ? JSON.stringify([params.appId, targetId, msg.messageId]) : JSON.stringify([params.appId, "c2c", targetId, msg.messageId]);
        const requestId = "qq:" + (0, import_node_crypto2.createHash)("sha256").update(JSON.stringify(chatType === "group" ? [this.botId, params.appId, this.sandbox, targetId, msg.messageId] : [this.botId, params.appId, this.sandbox, "c2c", targetId, msg.messageId])).digest("hex");
        if (!this.inboundImages.has(id)) this.inboundImages.set(id, { images, requestId, chatType, targetId, groupId: chatType === "group" ? msg.groupOpenid : void 0, senderId: msg.senderId, messageId: msg.messageId, at: Date.now() });
        if (this.inboundImages.size > 200) this.inboundImages.delete(this.inboundImages.keys().next().value);
      }
      const rawName = typeof msg.senderName === "string" && msg.senderName.trim() ? msg.senderName : typeof msg.raw?.author?.member_nickname === "string" && msg.raw.author.member_nickname.trim() ? msg.raw.author.member_nickname : typeof msg.raw?.author?.username === "string" ? msg.raw.author.username : "";
      const senderName = rawName.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
      this.notify("qq/message", { appId: params.appId, sandbox: this.sandbox, epoch: this.epoch, kind: chatType, chatType, rawEventType: msg.rawEventType, senderIsBot: false, ...chatType === "group" ? { groupId: msg.groupOpenid } : {}, senderId: msg.senderId, ...senderName ? { senderName } : {}, ...chatType === "group" ? { mentions: projectMentions(msg.mentions) } : {}, messageId: msg.messageId, timestamp: msg.timestamp, msgIdx: typeof msg.msgIdx === "string" && msg.msgIdx.trim() && msg.msgIdx.length <= 256 ? msg.msgIdx : void 0, text: msg.content, hasAttachments, imageCount: images.length, attachmentCode });
    });
    this.emitGateway();
    this.status("connecting");
    Promise.resolve().then(() => {
      if (current()) return bot.start();
    }).catch((err) => {
      bot.stop();
      if (current()) {
        this.gateway.recordError(err);
        this.emitGateway();
        this.status("error", "QQ_CONNECTION_FAILED");
      }
    });
    return { connecting: true };
  }
  async prepareImages(params) {
    this.pruneInbound();
    const chatType = params.chatType === "c2c" ? "c2c" : "group";
    const targetId = chatType === "c2c" ? params.senderId : params.groupId;
    const cacheKey = chatType === "c2c" ? JSON.stringify([params.appId, "c2c", targetId, params.messageId]) : JSON.stringify([params.appId, targetId, params.messageId]);
    const source = this.inboundImages.get(cacheKey);
    if (!this.client || params.appId !== this.appId || !source || source.requestId !== params.requestId || source.chatType !== void 0 && source.chatType !== chatType || source.targetId !== void 0 && source.targetId !== targetId || source.messageId !== params.messageId || params.epoch !== this.epoch || Date.now() - source.at > 6e5) throw fault2("IMAGE_EXPIRED", chatType === "c2c" ? "\u56FE\u7247\u6D88\u606F\u5DF2\u8FC7\u671F\u6216\u8FDE\u63A5\u5DF2\u66F4\u6362\uFF0C\u8BF7\u5728\u79C1\u804A\u91CD\u65B0\u53D1\u9001\u56FE\u7247\u3002" : "\u56FE\u7247\u6D88\u606F\u5DF2\u8FC7\u671F\u6216\u8FDE\u63A5\u5DF2\u66F4\u6362\uFF0C\u8BF7\u5728\u7FA4\u91CC\u53D1\u65B0\u7684\u56FE\u7247\u63D0\u95EE\u3002");
    if (this.imageTransfer) {
      if (this.imageTransfer.requestId === params.requestId) return this.imageDescriptor();
      throw fault2("IMAGE_BUSY", "\u6B63\u5728\u5904\u7406\u53E6\u4E00\u6761\u56FE\u7247\u6D88\u606F\u3002");
    }
    if (this.imageFlight) {
      if (this.imageFlight.requestId === params.requestId) return this.imageFlight.promise;
      throw fault2("IMAGE_BUSY", "\u6B63\u5728\u4E0B\u8F7D\u53E6\u4E00\u6761\u56FE\u7247\u6D88\u606F\u3002");
    }
    const generation = this.generation, flight = { requestId: params.requestId };
    flight.promise = (async () => {
      const images = await this.loadImages(source.images);
      if (generation !== this.generation || !this.client) throw fault2("IMAGE_EXPIRED", "\u8FDE\u63A5\u5DF2\u66F4\u6362\uFF0C\u8BF7\u53D1\u9001\u65B0\u7684\u56FE\u7247\u63D0\u95EE\u3002");
      this.imageTransfer = { id: generation + ":" + ++this.transferSequence, requestId: params.requestId, cacheKey, images };
      return this.imageDescriptor();
    })();
    this.imageFlight = flight;
    try {
      return await flight.promise;
    } finally {
      if (this.imageFlight === flight) this.imageFlight = null;
    }
  }
  imageDescriptor() {
    const t = this.imageTransfer;
    return { transferId: t.id, images: t.images.map((i) => ({ name: i.name, bytes: i.buffer.length })) };
  }
  imageChunk(params) {
    const t = this.imageTransfer, i = t?.images[params.index];
    if (!t || t.id !== params.transferId || !i || !Number.isInteger(params.index) || !Number.isInteger(params.offset) || params.offset < 0 || params.offset >= i.buffer.length || params.offset % (192 * 1024) !== 0) throw fault2("IMAGE_TRANSFER_INVALID", "\u56FE\u7247\u4F20\u8F93\u53C2\u6570\u65E0\u6548\u6216\u5DF2\u5931\u6548\u3002");
    const end = Math.min(params.offset + 192 * 1024, i.buffer.length);
    return { offset: params.offset, nextOffset: end, base64: i.buffer.subarray(params.offset, end).toString("base64"), done: end === i.buffer.length };
  }
  releaseImages(params) {
    if (this.imageTransfer?.id === params.transferId) {
      this.inboundImages.delete(this.imageTransfer.cacheKey);
      this.imageTransfer = null;
    }
    return { released: true };
  }
  // Inbound image metadata is only useful for a few minutes; never let the
  // cache grow across a long resident worker session.
  pruneInbound(now = Date.now()) {
    for (const [key, entry] of this.inboundImages) if (now - entry.at > 10 * 60 * 1e3) this.inboundImages.delete(key);
  }
  storageCall() {
    if (this.storage !== void 0) return typeof this.storage === "function" ? this.storage() : this.storage;
    return hostStorage();
  }
  // Prepare-time uploads are side-effect free (srvSendMsg:false). The one-shot
  // handoff copies are always reclaimed here, whether the call succeeds, fails
  // or is blocked by a per-group switch.
  async prepareMedia(params) {
    const handoffs = Array.isArray(params?.cindy_handoff_files) ? params.cindy_handoff_files : [];
    const refs = handoffs.map((file) => file?.ref).filter((ref) => typeof ref === "string" && HANDOFF_REF_RE.test(ref));
    for (const ref of refs) this.inFlightHandoffRefs.add(ref);
    const storage = this.storageCall();
    try {
      if (!this.client || params.appId !== this.appId || this.connectionState !== "connected" || params.epoch !== this.epoch || !!params.sandbox !== !!this.sandbox) throw fault2("QQ_NOT_CONNECTED", "QQ \u8FDE\u63A5\u4E0D\u53EF\u7528\u6216\u5DF2\u66F4\u6362\uFF0C\u672A\u53D1\u9001\u3002");
      const scope = params.scope === "c2c" ? "c2c" : "group";
      const targetId = scope === "c2c" ? params.senderId : params.groupId;
      if (typeof targetId !== "string" || !GROUP_ID_RE.test(targetId)) throw fault2("INVALID_MEDIA", scope === "c2c" ? "\u79C1\u804A\u7528\u6237\u6807\u8BC6\u65E0\u6548\uFF0C\u672A\u53D1\u9001\u3002" : "\u76EE\u6807\u7FA4\u6807\u8BC6\u65E0\u6548\uFF0C\u672A\u53D1\u9001\u3002");
      if (!storage) throw fault2("STORAGE_UNSUPPORTED", "\u5F53\u524D Cindy \u5BBF\u4E3B\u4E0D\u652F\u6301\u5B58\u50A8\u8BFB\u53D6\uFF0C\u672A\u53D1\u9001\u56FE\u7247\u6216\u6587\u4EF6\u3002");
      const catalog = outboundCatalog({ attachments: params.attachments, cindy_handoff_files: handoffs });
      if (!catalog.count) throw fault2("INVALID_MEDIA", "\u6CA1\u6709\u53EF\u53D1\u9001\u7684\u56FE\u7247\u6216\u6587\u4EF6\u3002");
      const requestId = typeof params.requestId === "string" && params.requestId.length <= 160 ? params.requestId : "";
      const { items } = await prepareOutboundMedia({
        bot: this.client,
        scope,
        targetId,
        ...scope === "group" ? { groupId: params.groupId } : {},
        catalog,
        allowImages: params.allowImages === true,
        allowFiles: params.allowFiles === true,
        call: storage,
        notify: (event) => this.notify("qq/progress", { appId: this.appId, requestId, ...event })
      });
      return { items };
    } finally {
      await deleteHandoffCopies(storage, refs);
      for (const ref of refs) this.inFlightHandoffRefs.delete(ref);
    }
  }
  async cleanupHandoff(params) {
    const refs = Array.isArray(params?.refs) ? params.refs.filter((ref) => typeof ref === "string" && HANDOFF_REF_RE.test(ref)).slice(0, 16) : [];
    for (const ref of refs) this.inFlightHandoffRefs.add(ref);
    try {
      return { cleaned: await deleteHandoffCopies(this.storageCall(), refs) };
    } finally {
      for (const ref of refs) this.inFlightHandoffRefs.delete(ref);
    }
  }
  async sweepHandoff(params = {}) {
    this.pruneInbound();
    const maxAgeMs = Number.isSafeInteger(params.maxAgeMs) && params.maxAgeMs >= 10 * 60 * 1e3 && params.maxAgeMs <= 864e5 ? params.maxAgeMs : 60 * 60 * 1e3;
    return sweepHandoffCopies(this.storageCall(), { inflight: this.inFlightHandoffRefs, now: Date.now(), maxAgeMs });
  }
  async sendGroup(params) {
    if (!this.client || this.appId !== params.appId || this.connectionState !== "connected" || params.epoch !== this.epoch || params.sandbox !== void 0 && !!params.sandbox !== !!this.sandbox) throw fault2("QQ_NOT_CONNECTED", "QQ \u8FDE\u63A5\u4E0D\u53EF\u7528\u6216\u5DF2\u66F4\u6362\u3002");
    if (typeof params.groupId !== "string" || !GROUP_ID_RE.test(params.groupId) || typeof params.requestId !== "string" || !REQUEST_ID_RE.test(params.requestId) || params.text !== void 0 && typeof params.text !== "string") throw fault2("INVALID_GROUP_MESSAGE", "\u4E3B\u52A8\u6D88\u606F\u53C2\u6570\u4E0D\u6B63\u786E\u3002");
    const mentionAll = params.mentionAll === void 0 ? false : params.mentionAll;
    if (typeof mentionAll !== "boolean") throw fault2("INVALID_GROUP_MESSAGE", "\u4E3B\u52A8\u6D88\u606F @ \u53C2\u6570\u4E0D\u6B63\u786E\u3002");
    const mentionOpenids = [];
    if (params.mentionOpenids !== void 0) {
      if (!Array.isArray(params.mentionOpenids) || params.mentionOpenids.length > 5) throw fault2("INVALID_GROUP_MESSAGE", "\u4E3B\u52A8\u6D88\u606F @ \u6210\u5458\u6570\u91CF\u4E0D\u80FD\u8D85\u8FC7 5 \u4EBA\u3002");
      const seen = /* @__PURE__ */ new Set();
      for (const raw of params.mentionOpenids) {
        if (typeof raw !== "string" || !GROUP_ID_RE.test(raw)) throw fault2("INVALID_GROUP_MESSAGE", "\u4E3B\u52A8\u6D88\u606F @ \u6210\u5458\u6807\u8BC6\u65E0\u6548\u3002");
        if (!seen.has(raw)) {
          seen.add(raw);
          mentionOpenids.push(raw);
        }
      }
    }
    const hasMentions = mentionAll || mentionOpenids.length > 0;
    const text = params.text ?? "";
    if (text.length > 1800) throw fault2("INVALID_GROUP_MESSAGE", "\u4E3B\u52A8\u6D88\u606F\u53C2\u6570\u4E0D\u6B63\u786E\u3002");
    if (QQ_AT_TAG_RE.test(text)) throw fault2("INVALID_GROUP_MESSAGE", "\u8BF7\u52FF\u5728 text \u4E2D\u76F4\u63A5\u4E66\u5199 <qqbot-at-*> \u6807\u7B7E\u3002");
    if (hasMentions && !text.trim()) throw fault2("INVALID_GROUP_MESSAGE", "@ \u7FA4\u6210\u5458\u6216 @\u5168\u4F53\u6210\u5458 \u9700\u540C\u65F6\u63D0\u4F9B\u6587\u5B57\u5185\u5BB9\u3002");
    const media = normalizeMedia(params.media, "INVALID_GROUP_MESSAGE");
    const items = [...text.trim() ? [{ kind: "text", text }] : [], ...media];
    if (!items.length) throw fault2("INVALID_GROUP_MESSAGE", "\u8BF7\u63D0\u4F9B\u6587\u5B57\u6216\u81F3\u5C11\u4E00\u4E2A\u56FE\u7247/\u6587\u4EF6\u3002");
    this.proactiveInFlight ??= /* @__PURE__ */ new Map();
    this.proactiveSends ??= /* @__PURE__ */ new Map();
    const sandbox = !!this.sandbox;
    const identity = JSON.stringify([text, media.map((item) => [item.kind, item.sha256, item.fileName]), ...hasMentions ? [{ mentionAll, mentionOpenids }] : []]);
    const live = this.proactiveInFlight.get(params.requestId);
    if (live) {
      if (live.appId !== params.appId || live.sandbox !== sandbox || live.groupId !== params.groupId || live.identity !== identity) throw fault2("GROUP_MESSAGE_CONFLICT", "\u540C\u4E00\u4E3B\u52A8\u6D88\u606F\u8BF7\u6C42\u5DF2\u6709\u4E0D\u540C\u5185\u5BB9\u3002");
      throw fault2("QQ_SEND_UNCERTAIN", "\u4E3B\u52A8\u6D88\u606F\u6B63\u5728\u53D1\u9001\u6216\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u67E5\u770B\u76EE\u6807\u7FA4\u3002");
    }
    const old = this.proactiveSends.get(params.requestId);
    if (old) {
      if (old.appId !== params.appId || old.sandbox !== sandbox || old.groupId !== params.groupId || old.identity !== identity) throw fault2("GROUP_MESSAGE_CONFLICT", "\u540C\u4E00\u4E3B\u52A8\u6D88\u606F\u8BF7\u6C42\u5DF2\u6709\u4E0D\u540C\u5185\u5BB9\u3002");
      if (old.result) return old.result;
      throw fault2("QQ_SEND_UNCERTAIN", "\u4E3B\u52A8\u6D88\u606F\u6B63\u5728\u53D1\u9001\u6216\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u67E5\u770B\u76EE\u6807\u7FA4\u3002");
    }
    const bot = this.client, generation = this.generation;
    const record = { appId: params.appId, sandbox, groupId: params.groupId, identity };
    this.proactiveInFlight.set(params.requestId, record);
    const sentItems = [];
    let mentionsApplied, mentionFallback;
    try {
      for (let index = 0; index < items.length; index++) {
        const item = items[index], seq = index + 1;
        let result;
        if (item.kind === "text") {
          if (hasMentions) {
            const mentionTags = [
              ...mentionAll ? ["<qqbot-at-everyone />"] : [],
              ...mentionOpenids.map((id) => `<qqbot-at-user id="${id}" />`)
            ];
            const markdownContent = `${mentionTags.join(" ")} ${item.text}`;
            const targetPath = "/v2/groups/" + params.groupId + "/messages";
            try {
              result = await bot.send({
                target: { scope: "group", targetId: params.groupId },
                msgType: 2,
                markdown: { content: markdownContent },
                extra: { msg_seq: seq }
              });
              mentionsApplied = true;
            } catch (textError) {
              if (this.client === bot && generation === this.generation && isUrlRejected(textError, targetPath)) {
                result = await bot.sendText({ scope: "group", targetId: params.groupId }, item.text);
                mentionsApplied = false;
                mentionFallback = "plain_text_url_rejected";
              } else {
                throw textError;
              }
            }
          } else {
            result = await bot.sendText({ scope: "group", targetId: params.groupId }, item.text);
          }
        } else {
          result = await bot.send({ target: { scope: "group", targetId: params.groupId }, msgType: 7, media: { file_info: item.fileInfo }, extra: { msg_seq: seq } });
        }
        if (this.client !== bot || generation !== this.generation || typeof result?.id !== "string" || !result.id || result.id.length > 512) throw fault2("QQ_SEND_UNCERTAIN", "QQ \u672A\u786E\u8BA4\u4E3B\u52A8\u6D88\u606F\u53D1\u9001\u3002");
        sentItems.push(sentDescriptor(item.kind, result));
      }
      record.result = {
        sent: true,
        messageId: sentItems[0].messageId,
        ...sentItems.length > 1 ? { messageIds: sentItems.map((item) => item.messageId) } : {},
        sentItems,
        ...hasMentions ? { mentionsApplied: mentionsApplied !== false, ...mentionFallback ? { mentionFallback } : {} } : {},
        ...typeof sentItems[0].timestamp === "string" ? { timestamp: sentItems[0].timestamp } : {}
      };
      return record.result;
    } catch (error) {
      const explicit = Number.isInteger(error?.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 500;
      if (sentItems.length === 0 && explicit && this.client === bot && generation === this.generation) {
        const code = Number.isSafeInteger(error.bizCode) && error.bizCode > 0 && error.bizCode < 1e10 ? "QQ_API_" + error.bizCode : "QQ_HTTP_" + error.httpStatus;
        throw fault2(code, "QQ \u62D2\u7EDD\u4E3B\u52A8\u6D88\u606F\uFF0C\u8BF7\u68C0\u67E5\u673A\u5668\u4EBA\u6743\u9650\u3001\u7FA4\u6210\u5458\u8D44\u683C\u548C\u53D1\u9001\u914D\u989D\u3002");
      }
      throw fault2("QQ_SEND_UNCERTAIN", "\u4E3B\u52A8\u6D88\u606F\u53D1\u9001\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u67E5\u770B\u76EE\u6807\u7FA4\uFF1B\u4E0D\u8981\u81EA\u52A8\u91CD\u53D1\u3002");
    } finally {
      this.proactiveInFlight.delete(params.requestId);
      this.proactiveSends.set(params.requestId, record);
      if (this.proactiveSends.size > 200) this.proactiveSends.delete(this.proactiveSends.keys().next().value);
    }
  }
  async sendPrivateNotice(params) {
    if (!this.client || this.appId !== params.appId || this.connectionState !== "connected" || params.epoch !== this.epoch || !!params.sandbox !== !!this.sandbox) {
      throw fault2("QQ_NOT_CONNECTED", "\u6240\u9009\u673A\u5668\u4EBA\u8FDE\u63A5\u4E0D\u53EF\u7528\uFF0C\u672A\u53D1\u9001\u79C1\u804A\u63D0\u9192\u3002");
    }
    if (![params.userId, params.requestId].every((x) => typeof x === "string" && x.length > 0 && x.length <= 160) || typeof params.text !== "string") {
      throw fault2("INVALID_ADMIN_NOTICE", "\u79C1\u804A\u63D0\u9192\u53C2\u6570\u65E0\u6548\u3002");
    }
    const text = params.text.trim();
    if (!text || text.length > 600 || QQ_AT_TAG_RE.test(text)) {
      throw fault2("INVALID_ADMIN_NOTICE", "\u79C1\u804A\u63D0\u9192\u6B63\u6587\u987B\u4E3A 1 \u5230 600 \u5B57\u7EAF\u6587\u672C\uFF0C\u4E14\u4E0D\u80FD\u5305\u542B @ \u6807\u7B7E\u3002");
    }
    this.privateNoticeInFlight ??= /* @__PURE__ */ new Map();
    this.privateNoticeSends ??= /* @__PURE__ */ new Map();
    const sandbox = !!this.sandbox;
    const live = this.privateNoticeInFlight.get(params.requestId);
    if (live) {
      if (live.appId !== params.appId || live.sandbox !== sandbox || live.userId !== params.userId || live.text !== text) {
        throw fault2("ADMIN_NOTICE_CONFLICT", "\u540C\u4E00\u79C1\u804A\u63D0\u9192\u7F16\u53F7\u5DF2\u6709\u4E0D\u540C\u5185\u5BB9\u3002");
      }
      throw fault2("QQ_SEND_UNCERTAIN", "\u79C1\u804A\u63D0\u9192\u6B63\u5728\u53D1\u9001\u6216\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u6838\u5B9E\u540E\u518D\u51B3\u5B9A\u3002");
    }
    const old = this.privateNoticeSends.get(params.requestId);
    if (old) {
      if (old.appId !== params.appId || old.sandbox !== sandbox || old.userId !== params.userId || old.text !== text) {
        throw fault2("ADMIN_NOTICE_CONFLICT", "\u540C\u4E00\u79C1\u804A\u63D0\u9192\u7F16\u53F7\u5DF2\u6709\u4E0D\u540C\u5185\u5BB9\u3002");
      }
      if (old.result) return old.result;
      if (old.rejectedCode) throw fault2(old.rejectedCode, "QQ \u62D2\u7EDD\u79C1\u804A\u4E3B\u52A8\u63D0\u9192\uFF0C\u8BF7\u68C0\u67E5\u914D\u989D\u6216\u673A\u5668\u4EBA\u6743\u9650\u3002");
      throw fault2("QQ_SEND_UNCERTAIN", "\u79C1\u804A\u63D0\u9192\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u6838\u5B9E\uFF0C\u4E0D\u8981\u6362\u7F16\u53F7\u91CD\u53D1\u3002");
    }
    if (this.privateNoticeSends.size + this.privateNoticeInFlight.size >= 200) {
      for (const [k, v] of this.privateNoticeSends) {
        if (v.result || v.rejectedCode) {
          this.privateNoticeSends.delete(k);
          if (this.privateNoticeSends.size + this.privateNoticeInFlight.size < 200) break;
        }
      }
      if (this.privateNoticeSends.size + this.privateNoticeInFlight.size >= 200) {
        throw fault2("ADMIN_NOTICE_INBOX_FULL", "\u79C1\u804A\u63D0\u9192\u72B6\u6001\u7F13\u5B58\u5DF2\u6EE1\uFF0C\u672A\u6DD8\u6C70\u672A\u51B3\u8BB0\u5F55\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\u3002");
      }
    }
    const bot = this.client, generation = this.generation;
    const record = { appId: params.appId, sandbox, userId: params.userId, text };
    this.privateNoticeInFlight.set(params.requestId, record);
    try {
      const result = await bot.sendText({ scope: "c2c", targetId: params.userId }, text);
      if (this.client !== bot || generation !== this.generation || typeof result?.id !== "string" || !result.id || result.id.length > 512) {
        throw fault2("QQ_SEND_UNCERTAIN", "QQ \u672A\u786E\u8BA4\u79C1\u804A\u63D0\u9192\u53D1\u9001\u3002");
      }
      record.result = {
        sent: true,
        messageId: result.id,
        ...typeof result.timestamp === "string" ? { timestamp: result.timestamp } : {}
      };
      return record.result;
    } catch (error) {
      if (error?.code === "QQ_SEND_UNCERTAIN") throw error;
      const explicit = Number.isInteger(error?.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 500;
      if (explicit && this.client === bot && generation === this.generation) {
        const code = Number.isSafeInteger(error.bizCode) && error.bizCode > 0 && error.bizCode < 1e10 ? "QQ_API_" + error.bizCode : "QQ_HTTP_" + error.httpStatus;
        record.rejectedCode = code;
        throw fault2(code, "QQ \u62D2\u7EDD\u79C1\u804A\u4E3B\u52A8\u63D0\u9192\uFF0C\u8BF7\u68C0\u67E5\u914D\u989D\u6216\u673A\u5668\u4EBA\u6743\u9650\u3002");
      }
      throw fault2("QQ_SEND_UNCERTAIN", "\u79C1\u804A\u63D0\u9192\u53D1\u9001\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u67E5\u770B\u79C1\u804A\uFF0C\u4E0D\u8981\u81EA\u52A8\u91CD\u53D1\u3002");
    } finally {
      this.privateNoticeInFlight.delete(params.requestId);
      this.privateNoticeSends.set(params.requestId, record);
    }
  }
  async acknowledge(params) {
    const { appId, sandbox, epoch, groupId, messageId, msgIdx, senderId } = params;
    if (!this.client || this.appId !== appId || this.connectionState !== "connected" || epoch !== this.epoch || !!sandbox !== !!this.sandbox)
      throw fault2("QQ_NOT_CONNECTED", "\u539F\u673A\u5668\u4EBA\u8FDE\u63A5\u5DF2\u5931\u6548\uFF0C\u672A\u53D1\u9001\u3002");
    if (!validMessageId(messageId) || ![groupId, senderId].every((x) => typeof x === "string" && x.length > 0 && x.length <= 160) || msgIdx !== void 0 && (typeof msgIdx !== "string" || !msgIdx.trim() || msgIdx.length > 256) || !msgIdx && !/^[a-zA-Z0-9_-]+$/.test(senderId)) throw fault2("INVALID_REPLY", "\u56DE\u6267\u76EE\u6807\u65E0\u6548\u3002");
    if (params.text !== void 0 && (typeof params.text !== "string" || params.text.trim().length > 1800)) throw fault2("INVALID_REPLY", "\u56DE\u6267\u6587\u6848\u65E0\u6548\u3002");
    const content = typeof params.text === "string" && params.text.trim() ? params.text.trim() : "\u6536\u5230\u5566\uFF0C\u6B63\u5728\u5904\u7406 \u{1F440}";
    const result = await this.client.send({
      target: { scope: "group", targetId: groupId, msgId: messageId },
      ...msgIdx ? { msgType: 0, content, messageReference: { message_id: msgIdx } } : { msgType: 2, markdown: { content: `<qqbot-at-user id="${senderId}" /> ${content}` } },
      extra: { msg_seq: 1 }
    });
    return { sent: typeof result?.id === "string" && !!result.id.trim() };
  }
  async commandReply(params) {
    const c2c = params.chatType === "c2c" || params.scope === "c2c";
    const targetId = c2c ? params.senderId : params.groupId;
    const { appId, sandbox, epoch, messageId, msgIdx, senderId } = params;
    const text = typeof params.text === "string" ? params.text.trim() : "";
    const fallbackText = typeof params.fallbackText === "string" ? params.fallbackText.trim() : "";
    if (!this.client || this.appId !== appId || this.connectionState !== "connected" || epoch !== this.epoch || !!sandbox !== !!this.sandbox) {
      throw fault2("QQ_NOT_CONNECTED", "\u539F\u673A\u5668\u4EBA\u8FDE\u63A5\u5DF2\u5931\u6548\uFF0C\u672A\u53D1\u9001\u3002");
    }
    if (!validMessageId(messageId) || ![targetId, senderId].every((x) => typeof x === "string" && x.length > 0 && x.length <= 160) || !text || text.length > 1800 || fallbackText.length > 1800 || msgIdx !== void 0 && (typeof msgIdx !== "string" || !msgIdx.trim() || msgIdx.length > 256) || !c2c && !msgIdx && !/^[a-zA-Z0-9_-]+$/.test(senderId)) {
      throw fault2("INVALID_REPLY", "\u6307\u4EE4\u56DE\u590D\u53C2\u6570\u65E0\u6548\u3002");
    }
    const bot = this.client, generation = this.generation;
    const target = { scope: c2c ? "c2c" : "group", targetId, msgId: messageId };
    const targetPath = c2c ? "/v2/users/" + targetId + "/messages" : "/v2/groups/" + targetId + "/messages";
    const preferMarkdown = !c2c && !msgIdx;
    const sendCmd = (body, useMarkdown) => bot.send({
      target,
      ...useMarkdown ? { msgType: 2, markdown: { content: `<qqbot-at-user id="${senderId}" /> ${body}` } } : { msgType: 0, content: body, ...msgIdx ? { messageReference: { message_id: msgIdx } } : {} },
      extra: { msg_seq: 1 }
    });
    let result, usedFallback = false;
    try {
      try {
        result = await sendCmd(text, preferMarkdown);
      } catch (err1) {
        if (preferMarkdown && this.client === bot && generation === this.generation && isUrlRejected(err1, targetPath)) {
          result = await sendCmd(text, false);
        } else {
          throw err1;
        }
      }
    } catch (err2) {
      if (fallbackText && fallbackText !== text && this.client === bot && generation === this.generation && isUrlRejected(err2, targetPath)) {
        try {
          usedFallback = true;
          result = await sendCmd(fallbackText, false);
        } catch (err3) {
          if (this.client !== bot || generation !== this.generation) return { sent: false, outcome: "uncertain", code: "QQ_SEND_UNCERTAIN" };
          const out = rejectedMessage(err3, targetPath);
          return out.outcome === "rejected" ? { sent: false, outcome: "rejected", code: out.code } : { sent: false, outcome: "uncertain", code: "QQ_SEND_UNCERTAIN" };
        }
      } else {
        if (this.client !== bot || generation !== this.generation) return { sent: false, outcome: "uncertain", code: "QQ_SEND_UNCERTAIN" };
        const out = rejectedMessage(err2, targetPath);
        return out.outcome === "rejected" ? { sent: false, outcome: "rejected", code: out.code } : { sent: false, outcome: "uncertain", code: "QQ_SEND_UNCERTAIN" };
      }
    }
    if (this.client !== bot || generation !== this.generation || typeof result?.id !== "string" || !result.id.trim() || result.id.length > 512) {
      return { sent: false, outcome: "uncertain", code: "QQ_SEND_UNCERTAIN" };
    }
    return { sent: true, messageId: result.id, ...usedFallback ? { fallback: "pickup_code" } : {} };
  }
  reply(params) {
    return this.sendFinal(params, "reply");
  }
  finalActive(params) {
    return this.sendFinal(params, "active");
  }
  async sendFinal(params, stage) {
    const c2c = params.chatType === "c2c" || params.scope === "c2c";
    const targetId = c2c ? params.senderId : params.groupId;
    const requireTargetMention = params.requireTargetMention === true;
    if (!this.client || this.appId !== params.appId || this.connectionState !== "connected" || params.epoch !== this.epoch || !!params.sandbox !== !!this.sandbox) throw fault2("QQ_NOT_CONNECTED", "\u539F\u673A\u5668\u4EBA\u8FDE\u63A5\u5DF2\u5931\u6548\uFF0C\u672A\u53D1\u9001\u3002");
    if (!validMessageId(params.messageId) || ![targetId, params.requestId].every((x) => typeof x === "string" && x.length > 0 && x.length <= 160) || params.text !== void 0 && typeof params.text !== "string" || (params.text ?? "").length > 1800 || params.msgIdx !== void 0 && (typeof params.msgIdx !== "string" || !params.msgIdx || params.msgIdx.length > 256)) throw fault2("INVALID_REPLY", "\u539F\u8BF7\u6C42\u6216\u6700\u7EC8\u7B54\u6848\u65E0\u6548\u3002");
    if (requireTargetMention && (typeof params.senderId !== "string" || params.senderId.length > 160 || !/^[a-zA-Z0-9_-]+$/.test(params.senderId))) throw fault2("INVALID_REPLY", "/btw \u56DE\u590D\u76EE\u6807\u6210\u5458\u65F6\u7F3A\u5C11\u6709\u6548\u7684\u76EE\u6807\u6210\u5458\u6807\u8BC6\uFF0C\u672A\u53D1\u9001\u3002");
    const text = params.text ?? "";
    const media = normalizeMedia(params.media, "INVALID_REPLY");
    const items = [...text.trim() ? [{ kind: "text", text }] : [], ...media];
    if (!items.length) throw fault2("INVALID_REPLY", "\u539F\u8BF7\u6C42\u6216\u6700\u7EC8\u7B54\u6848\u65E0\u6548\u3002");
    const fromIndex = params.fromIndex === void 0 ? 0 : params.fromIndex;
    if (!Number.isSafeInteger(fromIndex) || fromIndex < 0 || fromIndex >= items.length) throw fault2("INVALID_REPLY", "\u539F\u8BF7\u6C42\u6216\u6700\u7EC8\u7B54\u6848\u65E0\u6548\u3002");
    if (requireTargetMention && fromIndex === 0 && items[0]?.kind !== "text") throw fault2("INVALID_REPLY", "/btw \u56DE\u590D\u76EE\u6807\u6210\u5458\u65F6\u5FC5\u987B\u5305\u542B\u6587\u5B57\u4EE5 @ \u76EE\u6807\u6210\u5458\u3002");
    this.finalRecords ??= /* @__PURE__ */ new Map();
    const signature = JSON.stringify([params.appId, !!params.sandbox, c2c ? "c2c" : "group", targetId, params.messageId, text, params.msgIdx, params.senderId, requireTargetMention, media.map((item) => [item.kind, item.sha256, item.fileName])]);
    const recordKey = JSON.stringify([params.requestId, params.replySeq || 1]);
    let record = this.finalRecords.get(recordKey);
    if (record && record.signature !== signature) throw fault2("FINAL_CONFLICT", "\u540C\u4E00\u8BF7\u6C42\u5DF2\u6709\u4E0D\u540C\u6700\u7EC8\u7B54\u6848\u3002");
    if (!record) {
      if (stage !== "reply") throw fault2("FINAL_STATE_REQUIRED", "\u6CA1\u6709\u672C\u6B21\u660E\u786E\u88AB\u52A8\u5931\u8D25\u8BB0\u5F55\uFF0C\u672A\u4E3B\u52A8\u53D1\u9001\u3002");
      if (this.finalRecords.size >= 200) {
        for (const [key, old] of this.finalRecords) if (old.reply?.sent || old.reply?.terminal || old.active?.sent || old.active?.outcome === "rejected") {
          this.finalRecords.delete(key);
          if (this.finalRecords.size < 200) break;
        }
      }
      if (this.finalRecords.size >= 200) throw fault2("FINAL_INBOX_FULL", "\u53D1\u9001\u8BB0\u5F55\u5DF2\u6EE1\uFF0C\u672A\u5220\u9664\u672A\u77E5\u56DE\u6267\u3002");
      record = { signature };
      this.finalRecords.set(recordKey, record);
    }
    if (stage === "active" && (record.reply?.outcome !== "rejected" || record.reply?.terminal)) throw fault2("FINAL_STATE_REQUIRED", "\u88AB\u52A8\u7ED3\u679C\u672A\u660E\u786E\u62D2\u7EDD\u6216\u4E0D\u53EF\u4E3B\u52A8\u8865\u53D1\uFF0C\u672A\u4E3B\u52A8\u53D1\u9001\u3002");
    if (record[stage]) return record[stage];
    record[stage] = { sent: false, outcome: "uncertain", code: "QQ_SEND_UNCERTAIN" };
    const bot = this.client, generation = this.generation, startSeq = params.replySeq || 1, sentItems = [];
    const target = { scope: c2c ? "c2c" : "group", targetId, ...stage === "reply" ? { msgId: params.messageId } : {} };
    const settleUncertain = () => {
      record[stage] = { sent: false, outcome: "uncertain", code: "QQ_SEND_UNCERTAIN", sentItems };
      return record[stage];
    };
    let markdownPath = false, usedPlainFallback = false;
    try {
      for (let index = fromIndex; index < items.length; index++) {
        const item = items[index], seq = startSeq + index;
        let result;
        if (item.kind === "text") {
          const targetPath = c2c ? "/v2/users/" + targetId + "/messages" : "/v2/groups/" + params.groupId + "/messages";
          const preferMarkdown = !c2c && !!params.senderId;
          if (preferMarkdown) markdownPath = true;
          const buildTextPayload = (useMarkdown) => ({ target, ...useMarkdown ? { msgType: 2, markdown: { content: '<qqbot-at-user id="' + params.senderId + '" /> ' + item.text } } : { msgType: 0, content: item.text }, ...params.msgIdx && (c2c ? stage === "reply" : stage === "reply" || !params.senderId) ? { messageReference: { message_id: params.msgIdx } } : {}, extra: { msg_seq: seq } });
          try {
            result = await bot.send(buildTextPayload(preferMarkdown));
          } catch (textError) {
            if (preferMarkdown && this.client === bot && generation === this.generation && isUrlRejected(textError, targetPath)) {
              if (requireTargetMention) throw textError;
              result = await bot.send(buildTextPayload(false));
              usedPlainFallback = true;
            } else {
              throw textError;
            }
          }
        } else {
          result = await bot.send({ target, msgType: 7, media: { file_info: item.fileInfo }, extra: { msg_seq: seq } });
        }
        if (this.client !== bot || generation !== this.generation || typeof result?.id !== "string" || !result.id.trim() || result.id.length > 512) return settleUncertain();
        const refIdx = item.kind === "text" ? result.ext_info?.ref_idx : void 0;
        sentItems.push({ kind: item.kind, messageId: result.id, ...typeof refIdx === "string" && refIdx.trim() && refIdx.length <= 256 ? { refIdx } : {}, ...typeof result.timestamp === "string" ? { timestamp: result.timestamp } : {} });
      }
      const lastRef = sentItems.map((item) => item.refIdx).filter(Boolean).at(-1);
      record[stage] = { sent: true, messageId: sentItems[0].messageId, ...sentItems.length > 1 ? { messageIds: sentItems.map((item) => item.messageId) } : {}, sentItems, ...markdownPath ? { mentionsApplied: !usedPlainFallback } : {}, ...lastRef ? { refIdx: lastRef } : {} };
      return record[stage];
    } catch (error) {
      if (this.client !== bot || generation !== this.generation) return settleUncertain();
      const outcome = rejectedMessage(error, c2c ? "/v2/users/" + targetId + "/messages" : "/v2/groups/" + params.groupId + "/messages");
      if (outcome.outcome === "rejected") {
        record[stage] = { sent: false, outcome: "rejected", code: outcome.code, ...outcome.terminal ? { terminal: true } : {}, sentItems, remainingFrom: fromIndex + sentItems.length };
        return record[stage];
      }
      return settleUncertain();
    }
  }
};

// src/lan-server.mjs
var import_node_http = __toESM(require("node:http"), 1);
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path2 = __toESM(require("node:path"), 1);
var import_node_os = __toESM(require("node:os"), 1);
var import_node_crypto3 = require("node:crypto");

// src/lan-preview.mjs
var import_node_path = __toESM(require("node:path"), 1);
var import_node_zlib = __toESM(require("node:zlib"), 1);
var MAX_EXCEL_PREVIEW_BYTES = 16 * 1024 * 1024;
var MAX_CSV_PREVIEW_BYTES = 8 * 1024 * 1024;
var MAX_MARKDOWN_PREVIEW_BYTES = 2 * 1024 * 1024;
var MAX_ZIP_ENTRY_BYTES = 32 * 1024 * 1024;
var MAX_ZIP_TOTAL_BYTES = 48 * 1024 * 1024;
var MAX_PREVIEW_SHEETS = 50;
var MAX_PREVIEW_ROWS = 2e3;
var MAX_PREVIEW_COLS = 100;
var MAX_PREVIEW_TOTAL_CELLS = 1e5;
var MAX_MERGES_PER_SHEET = 2e3;
var MAX_SHEET_NAME_CHARS = 120;
var MAX_CELL_TEXT_CHARS = 4e3;
var MAX_PREVIEW_HTML_BYTES = 4 * 1024 * 1024;
var DAY_MS = 24 * 60 * 60 * 1e3;
var HTML_EXTS = /* @__PURE__ */ new Set([".html", ".htm"]);
var EXCEL_EXTS = /* @__PURE__ */ new Set([".xlsx", ".xlsm", ".xls", ".csv", ".tsv"]);
var MARKDOWN_EXTS = /* @__PURE__ */ new Set([".md", ".markdown"]);
var SVG_EXTS = /* @__PURE__ */ new Set([".svg"]);
var INLINE_MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};
function classifyPreviewMode(fileName) {
  const ext = import_node_path.default.extname(String(fileName || "")).toLowerCase();
  if (HTML_EXTS.has(ext)) return "html";
  if (EXCEL_EXTS.has(ext)) return "excel";
  if (MARKDOWN_EXTS.has(ext)) return "markdown";
  if (SVG_EXTS.has(ext)) return "svg";
  if (Object.prototype.hasOwnProperty.call(INLINE_MIME_BY_EXT, ext)) return "inline";
  return "download";
}
function isPreviewableFile(fileName) {
  return classifyPreviewMode(fileName) !== "download";
}
function inlineMimeFor(fileName) {
  const ext = import_node_path.default.extname(String(fileName || "")).toLowerCase();
  return INLINE_MIME_BY_EXT[ext] || "application/octet-stream";
}
function escapeHtml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
function formatRemaining(expiresAt, now) {
  if (expiresAt === null || expiresAt === void 0) return "\u6C38\u4E45\u6709\u6548";
  const left = expiresAt - now;
  if (left <= 0) return "\u5373\u5C06\u8FC7\u671F";
  const hours = Math.ceil(left / (60 * 60 * 1e3));
  if (hours < 24) return `\u5269\u4F59 ${hours} \u5C0F\u65F6`;
  return `\u5269\u4F59 ${Math.ceil(left / DAY_MS)} \u5929`;
}
function decodeTextBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return "";
  if (buf.length >= 3 && buf[0] === 239 && buf[1] === 187 && buf[2] === 191) {
    return buf.subarray(3).toString("utf8");
  }
  if (buf.length >= 2 && buf[0] === 255 && buf[1] === 254) {
    return buf.subarray(2).toString("utf16le");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder("gb18030").decode(buf);
    } catch {
      return buf.toString("utf8");
    }
  }
}
function detectHtmlCharsetFromSample(sample, isTruncated = false) {
  if (!Buffer.isBuffer(sample) || sample.length === 0) return "utf-8";
  if (sample.length >= 3 && sample[0] === 239 && sample[1] === 187 && sample[2] === 191) {
    return "utf-8";
  }
  if (sample.length >= 2 && (sample[0] === 255 && sample[1] === 254 || sample[0] === 254 && sample[1] === 255)) {
    return "utf-16";
  }
  let view = sample;
  if (isTruncated && view.length > 4) {
    let trim = 0;
    while (trim < 3 && trim < view.length && (view[view.length - 1 - trim] & 192) === 128) {
      trim++;
    }
    if (trim < view.length && (view[view.length - 1 - trim] & 128) !== 0) {
      const lead = view[view.length - 1 - trim];
      const expectedLen = (lead & 224) === 192 ? 2 : (lead & 240) === 224 ? 3 : (lead & 248) === 240 ? 4 : 1;
      if (trim + 1 < expectedLen) view = view.subarray(0, view.length - 1 - trim);
    }
  }
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(view);
    const head = decoded.slice(0, 4096).toLowerCase();
    if (/charset\s*=\s*["']?\s*(?:gbk|gb2312|gb18030)\b/.test(head)) return "gb18030";
    return "utf-8";
  } catch {
    return "gb18030";
  }
}
function isOle2Container(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 8 && buf[0] === 208 && buf[1] === 207 && buf[2] === 17 && buf[3] === 224 && buf[4] === 161 && buf[5] === 177 && buf[6] === 26 && buf[7] === 225;
}
function isZipSignature(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 4 && buf[0] === 80 && buf[1] === 75 && (buf[2] === 3 || buf[2] === 5 || buf[2] === 7);
}
function readZipEntries(buf, limits = {}) {
  const maxEntryBytes = limits.maxEntryBytes ?? MAX_ZIP_ENTRY_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? MAX_ZIP_TOTAL_BYTES;
  if (!isZipSignature(buf)) {
    throw Object.assign(new Error("Not a ZIP archive"), { code: "INVALID_ZIP" });
  }
  const minEocd = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === 101010256) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    throw Object.assign(new Error("Missing ZIP EOCD"), { code: "INVALID_ZIP" });
  }
  let entryCount = buf.readUInt16LE(eocdOffset + 10);
  let cdSize = buf.readUInt32LE(eocdOffset + 12);
  let cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if ((entryCount === 65535 || cdSize === 4294967295 || cdOffset === 4294967295) && eocdOffset >= 20) {
    const locOffset = eocdOffset - 20;
    if (buf.readUInt32LE(locOffset) === 117853008) {
      const zip64EocdOffset = Number(buf.readBigUInt64LE(locOffset + 8));
      if (zip64EocdOffset >= 0 && zip64EocdOffset + 56 <= buf.length && buf.readUInt32LE(zip64EocdOffset) === 101075792) {
        entryCount = Number(buf.readBigUInt64LE(zip64EocdOffset + 32));
        cdSize = Number(buf.readBigUInt64LE(zip64EocdOffset + 40));
        cdOffset = Number(buf.readBigUInt64LE(zip64EocdOffset + 48));
      }
    }
  }
  if (cdOffset < 0 || cdSize < 0 || cdOffset + cdSize > buf.length || entryCount > 2e4) {
    throw Object.assign(new Error("Corrupt ZIP central directory"), { code: "INVALID_ZIP" });
  }
  const entries = /* @__PURE__ */ new Map();
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  for (let i = 0; i < entryCount && pos + 46 <= cdEnd; i++) {
    if (buf.readUInt32LE(pos) !== 33639248) break;
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    let compSize = buf.readUInt32LE(pos + 20);
    let uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    let localHeaderOffset = buf.readUInt32LE(pos + 42);
    const nameStart = pos + 46;
    const extraStart = nameStart + nameLen;
    const nextPos = extraStart + extraLen + commentLen;
    if (nextPos > cdEnd) break;
    if (compSize === 4294967295 || uncompSize === 4294967295 || localHeaderOffset === 4294967295) {
      let ep = extraStart;
      const eEnd = extraStart + extraLen;
      while (ep + 4 <= eEnd) {
        const hdrId = buf.readUInt16LE(ep);
        const dataLen = buf.readUInt16LE(ep + 2);
        ep += 4;
        if (ep + dataLen > eEnd) break;
        if (hdrId === 1) {
          let zp = ep;
          if (uncompSize === 4294967295 && zp + 8 <= ep + dataLen) {
            uncompSize = Number(buf.readBigUInt64LE(zp));
            zp += 8;
          }
          if (compSize === 4294967295 && zp + 8 <= ep + dataLen) {
            compSize = Number(buf.readBigUInt64LE(zp));
            zp += 8;
          }
          if (localHeaderOffset === 4294967295 && zp + 8 <= ep + dataLen) {
            localHeaderOffset = Number(buf.readBigUInt64LE(zp));
            zp += 8;
          }
          break;
        }
        ep += dataLen;
      }
    }
    const rawName = buf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const normName = rawName.replace(/\\/g, "/").replace(/^\/+/, "");
    entries.set(normName.toLowerCase(), {
      name: normName,
      flags,
      method,
      compSize,
      uncompSize,
      localHeaderOffset
    });
    pos = nextPos;
  }
  let totalDecompressed = 0;
  function readEntryText(targetPath) {
    const key = String(targetPath || "").replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    const entry = entries.get(key);
    if (!entry) return null;
    if ((entry.flags & 1) !== 0) {
      throw Object.assign(new Error("ZIP entry is encrypted"), { code: "ENCRYPTED" });
    }
    if (entry.uncompSize > maxEntryBytes) {
      throw Object.assign(new Error("ZIP entry exceeds preview limit"), { code: "PREVIEW_LIMIT" });
    }
    const lh = entry.localHeaderOffset;
    if (lh < 0 || lh + 30 > buf.length || buf.readUInt32LE(lh) !== 67324752) {
      throw Object.assign(new Error("Invalid ZIP local header"), { code: "INVALID_ZIP" });
    }
    const lNameLen = buf.readUInt16LE(lh + 26);
    const lExtraLen = buf.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + entry.compSize;
    if (dataEnd > buf.length || dataStart < 0) {
      throw Object.assign(new Error("ZIP entry out of bounds"), { code: "INVALID_ZIP" });
    }
    const remainingBudget = maxTotalBytes - totalDecompressed;
    if (remainingBudget <= 0) {
      throw Object.assign(new Error("ZIP total decompressed size exceeds limit"), { code: "PREVIEW_LIMIT" });
    }
    const cap = Math.min(maxEntryBytes, remainingBudget);
    const slice = buf.subarray(dataStart, dataEnd);
    let out;
    if (entry.method === 0) {
      if (slice.length > cap) {
        throw Object.assign(new Error("ZIP entry exceeds preview limit"), { code: "PREVIEW_LIMIT" });
      }
      out = slice;
    } else if (entry.method === 8) {
      try {
        out = import_node_zlib.default.inflateRawSync(slice, { maxOutputLength: cap });
      } catch (err) {
        if (err?.code === "ERR_BUFFER_TOO_LARGE" || /maxOutputLength/i.test(String(err?.message || ""))) {
          throw Object.assign(new Error("ZIP entry exceeds preview limit"), { code: "PREVIEW_LIMIT" });
        }
        throw Object.assign(new Error("Failed to decompress ZIP entry"), { code: "INVALID_ZIP" });
      }
    } else {
      throw Object.assign(new Error(`Unsupported ZIP compression method ${entry.method}`), { code: "UNSUPPORTED_ZIP" });
    }
    totalDecompressed += out.length;
    return out.toString("utf8");
  }
  return { entries, readEntryText };
}
function isXmlNameChar(code) {
  return code >= 65 && code <= 90 || code >= 97 && code <= 122 || code >= 48 && code <= 57 || code === 95 || code === 45 || code === 58 || code === 46;
}
function localTagName(rawName) {
  const colon = rawName.indexOf(":");
  return colon >= 0 ? rawName.slice(colon + 1) : rawName;
}
function scanXmlTags(xml, onOpen, onClose) {
  const len = xml.length;
  let pos = 0;
  while (pos < len) {
    const lt = xml.indexOf("<", pos);
    if (lt < 0) break;
    const next = lt + 1 < len ? xml.charCodeAt(lt + 1) : 0;
    if (next === 33) {
      if (xml.startsWith("<!--", lt)) {
        const end2 = xml.indexOf("-->", lt + 4);
        if (end2 < 0) break;
        pos = end2 + 3;
        continue;
      }
      if (xml.startsWith("<![CDATA[", lt)) {
        const end2 = xml.indexOf("]]>", lt + 9);
        if (end2 < 0) break;
        pos = end2 + 3;
        continue;
      }
      const end = xml.indexOf(">", lt + 2);
      if (end < 0) break;
      pos = end + 1;
      continue;
    }
    if (next === 63) {
      const end = xml.indexOf("?>", lt + 2);
      if (end < 0) break;
      pos = end + 2;
      continue;
    }
    if (next === 47) {
      let nameEnd2 = lt + 2;
      while (nameEnd2 < len && isXmlNameChar(xml.charCodeAt(nameEnd2))) nameEnd2++;
      const gt2 = xml.indexOf(">", nameEnd2);
      if (gt2 < 0) break;
      if (onClose && nameEnd2 > lt + 2) {
        onClose(localTagName(xml.slice(lt + 2, nameEnd2)), lt, gt2 + 1);
      }
      pos = gt2 + 1;
      continue;
    }
    let nameEnd = lt + 1;
    while (nameEnd < len && isXmlNameChar(xml.charCodeAt(nameEnd))) nameEnd++;
    if (nameEnd === lt + 1) {
      pos = lt + 1;
      continue;
    }
    let quote = 0;
    let gt = -1;
    for (let i = nameEnd; i < len; i++) {
      const ch = xml.charCodeAt(i);
      if (quote) {
        if (ch === quote) quote = 0;
      } else if (ch === 34 || ch === 39) {
        quote = ch;
      } else if (ch === 62) {
        gt = i;
        break;
      }
    }
    if (gt < 0) break;
    const selfClosing = xml.charCodeAt(gt - 1) === 47;
    if (onOpen) {
      const attrEnd = selfClosing ? gt - 1 : gt;
      onOpen(localTagName(xml.slice(lt + 1, nameEnd)), nameEnd, attrEnd, selfClosing, lt, gt + 1);
    }
    pos = gt + 1;
  }
}
function decodeXmlEntities(text) {
  if (!text) return "";
  let out = text;
  if (out.includes("&")) {
    out = out.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity) => {
      if (entity === "amp") return "&";
      if (entity === "lt") return "<";
      if (entity === "gt") return ">";
      if (entity === "quot") return '"';
      if (entity === "apos") return "'";
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const cp = parseInt(entity.slice(2), 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 1114111 ? String.fromCodePoint(cp) : "";
      }
      if (entity.startsWith("#")) {
        const cp = parseInt(entity.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 1114111 ? String.fromCodePoint(cp) : "";
      }
      return "";
    });
  }
  if (out.includes("_x")) {
    out = out.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => {
      const code = parseInt(hex, 16);
      if (code === 13) return "";
      if (code === 10) return "\n";
      if (code === 9) return "	";
      return code >= 32 ? String.fromCharCode(code) : "";
    });
  }
  return out;
}
function parseXmlAttrsSlice(xml, start, end) {
  const attrs = {};
  let i = start;
  while (i < end) {
    while (i < end && xml.charCodeAt(i) <= 32) i++;
    const nameStart = i;
    while (i < end && isXmlNameChar(xml.charCodeAt(i))) i++;
    if (i === nameStart) {
      i++;
      continue;
    }
    const name = xml.slice(nameStart, i);
    while (i < end && xml.charCodeAt(i) <= 32) i++;
    if (i >= end || xml.charCodeAt(i) !== 61) continue;
    i++;
    while (i < end && xml.charCodeAt(i) <= 32) i++;
    if (i >= end) break;
    const q = xml.charCodeAt(i);
    if (q !== 34 && q !== 39) continue;
    i++;
    const valStart = i;
    const valEnd = xml.indexOf(q === 34 ? '"' : "'", valStart);
    if (valEnd < 0 || valEnd >= end) break;
    attrs[name] = decodeXmlEntities(xml.slice(valStart, valEnd));
    i = valEnd + 1;
  }
  return attrs;
}
function clampCellText(text, maxChars = MAX_CELL_TEXT_CHARS) {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + "\u2026";
}
function parseSharedStrings(xml, maxChars = MAX_CELL_TEXT_CHARS) {
  if (!xml) return [];
  const strings = [];
  let inSi = false;
  let rPhDepth = 0;
  let inT = false;
  let tStart = 0;
  let chunks = [];
  let curLen = 0;
  scanXmlTags(
    xml,
    (name, _aStart, _aEnd, selfClosing, _tagStart, tagEnd) => {
      if (name === "si") {
        if (selfClosing) {
          strings.push("");
          inSi = false;
        } else {
          inSi = true;
          rPhDepth = 0;
          inT = false;
          chunks = [];
          curLen = 0;
        }
      } else if (inSi && name === "rPh" && !selfClosing) {
        rPhDepth++;
      } else if (inSi && rPhDepth === 0 && name === "t" && !selfClosing) {
        inT = true;
        tStart = tagEnd;
      }
    },
    (name, tagStart) => {
      if (name === "t" && inSi && rPhDepth === 0 && inT) {
        if (curLen <= maxChars) {
          const decoded = decodeXmlEntities(xml.slice(tStart, tagStart));
          const budget = maxChars + 1 - curLen;
          const part = decoded.length > budget ? decoded.slice(0, budget) : decoded;
          chunks.push(part);
          curLen += part.length;
        }
        inT = false;
      } else if (name === "rPh" && rPhDepth > 0) {
        rPhDepth--;
      } else if (name === "si" && inSi) {
        strings.push(clampCellText(chunks.join(""), maxChars));
        inSi = false;
        inT = false;
        rPhDepth = 0;
      }
    }
  );
  return strings;
}
function classifyFormatCode(numFmtId, customFmt) {
  if (numFmtId === 9 || numFmtId === 10) return "percent";
  if (numFmtId >= 14 && numFmtId <= 17 || numFmtId >= 27 && numFmtId <= 31 || numFmtId >= 50 && numFmtId <= 58) return "date";
  if (numFmtId >= 18 && numFmtId <= 21 || numFmtId >= 32 && numFmtId <= 36 || numFmtId >= 45 && numFmtId <= 47) return "time";
  if (numFmtId === 22) return "datetime";
  if (!customFmt) return "general";
  const stripped = customFmt.split(";")[0].replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
  if (stripped.includes("%")) return "percent";
  const hasDate = /[yYdD]/.test(stripped);
  const hasTime = /[hHsS]/.test(stripped);
  if (hasDate && hasTime) return "datetime";
  if (hasDate) return "date";
  if (hasTime) return "time";
  return "general";
}
function parseStyles(xml) {
  if (!xml) return [];
  const customFmts = /* @__PURE__ */ new Map();
  const rawXfFmtIds = [];
  let inCellXfs = false;
  scanXmlTags(
    xml,
    (name, aStart, aEnd, selfClosing) => {
      if (name === "numFmt") {
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        const id = Number(attrs.numFmtId);
        if (Number.isInteger(id) && attrs.formatCode !== void 0) {
          customFmts.set(id, attrs.formatCode);
        }
      } else if (name === "cellXfs" && !selfClosing) {
        inCellXfs = true;
      } else if (inCellXfs && name === "xf") {
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        rawXfFmtIds.push(Number(attrs.numFmtId || 0));
      }
    },
    (name) => {
      if (name === "cellXfs") inCellXfs = false;
    }
  );
  return rawXfFmtIds.map((id) => classifyFormatCode(id, customFmts.get(id)));
}
function formatExcelDate(serial, kind, date1904) {
  if (!Number.isFinite(serial)) return String(serial);
  const wholeDays = Math.floor(serial);
  const frac = serial - wholeDays;
  let totalSec = Math.round(frac * 86400);
  let carryDays = 0;
  if (totalSec >= 86400) {
    carryDays = 1;
    totalSec -= 86400;
  } else if (totalSec < 0) {
    totalSec = 0;
  }
  const pad = (v) => String(v).padStart(2, "0");
  const hh = Math.floor(totalSec / 3600);
  const mm = Math.floor(totalSec % 3600 / 60);
  const ss = totalSec % 60;
  if (kind === "time" && wholeDays === 0) {
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
  }
  let utcMs;
  if (date1904) {
    utcMs = Date.UTC(1904, 0, 1) + (wholeDays + carryDays) * DAY_MS;
  } else {
    const adjDays = wholeDays >= 60 ? wholeDays - 1 : wholeDays;
    utcMs = Date.UTC(1899, 11, 31) + (adjDays + carryDays) * DAY_MS;
  }
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return String(serial);
  const datePart = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  if (kind === "date" && totalSec === 0) return datePart;
  return `${datePart} ${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}
function formatExcelNumber(rawValue, styleKind, date1904) {
  const num = Number(rawValue);
  if (!Number.isFinite(num)) return rawValue;
  if ((styleKind === "date" || styleKind === "datetime" || styleKind === "time") && num >= 0 && num < 2958466) {
    return formatExcelDate(num, styleKind, date1904);
  }
  if (styleKind === "percent") {
    const pct = Number((num * 100).toPrecision(12));
    return `${pct}%`;
  }
  if (rawValue.includes(".") || rawValue.includes("e") || rawValue.includes("E")) {
    return String(Number(num.toPrecision(15)));
  }
  return rawValue;
}
function colRefToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    const code = letters.charCodeAt(i);
    if (code >= 65 && code <= 90) idx = idx * 26 + (code - 64);
    else if (code >= 97 && code <= 122) idx = idx * 26 + (code - 96);
    else return -1;
  }
  return idx - 1;
}
function indexToColLetter(index) {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}
function parseCellRef(ref) {
  const m = /^([A-Za-z]{1,4})(\d+)$/.exec(String(ref || "").trim());
  if (!m) return null;
  const col = colRefToIndex(m[1]);
  const row = Number(m[2]) - 1;
  if (col < 0 || !Number.isInteger(row) || row < 0) return null;
  return { row, col };
}
function parseWorkbookSheets(zip) {
  const wbXml = zip.readEntryText("xl/workbook.xml");
  const relsXml = zip.readEntryText("xl/_rels/workbook.xml.rels");
  let date1904 = false;
  const rawSheets = [];
  if (wbXml) {
    scanXmlTags(wbXml, (name, aStart, aEnd) => {
      if (name === "workbookPr") {
        const attrs = parseXmlAttrsSlice(wbXml, aStart, aEnd);
        if (attrs.date1904 === "1" || attrs.date1904 === "true") date1904 = true;
      } else if (name === "sheet") {
        const attrs = parseXmlAttrsSlice(wbXml, aStart, aEnd);
        const rid = attrs["r:id"] || attrs.id || "";
        rawSheets.push({ name: clampCellText(attrs.name || "", MAX_SHEET_NAME_CHARS), rid });
      }
    });
  }
  const relTargets = /* @__PURE__ */ new Map();
  if (relsXml) {
    scanXmlTags(relsXml, (name, aStart, aEnd) => {
      if (name === "Relationship") {
        const attrs = parseXmlAttrsSlice(relsXml, aStart, aEnd);
        if (attrs.Id && attrs.Target) {
          const rawTarget = attrs.Target.replace(/\\/g, "/");
          const resolved = rawTarget.startsWith("/") ? import_node_path.default.posix.normalize(rawTarget.slice(1)) : import_node_path.default.posix.normalize(import_node_path.default.posix.join("xl", rawTarget));
          relTargets.set(attrs.Id, resolved);
        }
      }
    });
  }
  const sheets = [];
  for (const rs of rawSheets) {
    const target = relTargets.get(rs.rid);
    if (target && zip.entries.has(target.toLowerCase())) {
      sheets.push({ name: rs.name || `Sheet${sheets.length + 1}`, target });
    }
  }
  if (!sheets.length) {
    const found = [];
    for (const entry of zip.entries.values()) {
      const m = /^xl\/worksheets\/sheet(\d+)\.xml$/i.exec(entry.name);
      if (m) found.push({ num: Number(m[1]), name: `Sheet${m[1]}`, target: entry.name });
    }
    found.sort((a, b) => a.num - b.num);
    for (const s of found) sheets.push({ name: s.name, target: s.target });
  }
  return { sheets, date1904 };
}
function parseWorksheetXml(xml, sharedStrings, styles, date1904, limits, gridBudget) {
  const maxRows = limits.maxRows ?? MAX_PREVIEW_ROWS;
  const maxCols = limits.maxCols ?? MAX_PREVIEW_COLS;
  const maxMerges = limits.maxMerges ?? MAX_MERGES_PER_SHEET;
  const maxCellChars = limits.maxCellChars ?? MAX_CELL_TEXT_CHARS;
  const merges = [];
  const rowMap = /* @__PURE__ */ new Map();
  let maxRowSeen = -1;
  let maxColSeen = -1;
  let storedMaxRow = -1;
  let storedMaxCol = -1;
  let truncatedRows = false;
  let truncatedCols = false;
  let storedCount = 0;
  const maxStoredNonEmpty = Math.max(gridBudget.remaining, 0);
  let inSheetData = false;
  let inMergeCells = false;
  let inRow = false;
  let curRowIdx = 0;
  let nextRowIdx = 0;
  let nextColIdx = 0;
  let inCell = false;
  let cellRow = 0;
  let cellCol = 0;
  let cellType = "";
  let cellStyleIdx = -1;
  let inV = false;
  let vStart = 0;
  let vValue = null;
  let inIs = false;
  let rPhDepth = 0;
  let inT = false;
  let tStart = 0;
  let isChunks = [];
  let isLen = 0;
  const commitCell = () => {
    let text = "";
    let isNumber = false;
    if (cellType === "inlineStr") {
      text = clampCellText(isChunks.join(""), maxCellChars);
    } else if (vValue !== null) {
      const trimmed = vValue.trim();
      if (cellType === "s") {
        if (!trimmed) return;
        const sIdx = Number(trimmed);
        text = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : "";
      } else if (cellType === "str" || cellType === "e" || cellType === "d") {
        text = clampCellText(decodeXmlEntities(vValue), maxCellChars);
      } else if (cellType === "b") {
        if (!trimmed) return;
        text = trimmed === "1" || trimmed === "true" ? "TRUE" : "FALSE";
      } else {
        if (!trimmed) return;
        const styleKind = cellStyleIdx >= 0 && cellStyleIdx < styles.length ? styles[cellStyleIdx] : "general";
        text = clampCellText(formatExcelNumber(trimmed, styleKind, date1904), maxCellChars);
        isNumber = styleKind === "general" || styleKind === "percent";
      }
    } else {
      return;
    }
    if (text === "") return;
    if (cellRow > maxRowSeen) maxRowSeen = cellRow;
    if (cellCol > maxColSeen) maxColSeen = cellCol;
    if (cellRow >= maxRows) {
      truncatedRows = true;
      return;
    }
    if (cellCol >= maxCols) {
      truncatedCols = true;
      return;
    }
    if (storedCount >= maxStoredNonEmpty) {
      truncatedRows = true;
      return;
    }
    let rCells = rowMap.get(cellRow);
    if (!rCells) {
      rCells = /* @__PURE__ */ new Map();
      rowMap.set(cellRow, rCells);
    }
    rCells.set(cellCol, { text, isNumber });
    storedCount++;
    if (cellRow > storedMaxRow) storedMaxRow = cellRow;
    if (cellCol > storedMaxCol) storedMaxCol = cellCol;
  };
  scanXmlTags(
    xml,
    (name, aStart, aEnd, selfClosing, _tagStart, tagEnd) => {
      if (name === "sheetData") {
        if (!selfClosing) inSheetData = true;
        return;
      }
      if (name === "mergeCells") {
        if (!selfClosing) inMergeCells = true;
        return;
      }
      if (inMergeCells && name === "mergeCell") {
        if (merges.length >= maxMerges) return;
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        const parts = String(attrs.ref || "").split(":");
        if (parts.length === 2) {
          const a = parseCellRef(parts[0]);
          const b = parseCellRef(parts[1]);
          if (a && b && b.row >= a.row && b.col >= a.col && a.row < maxRows && a.col < maxCols) {
            merges.push({
              r1: a.row,
              c1: a.col,
              r2: Math.min(b.row, maxRows - 1),
              c2: Math.min(b.col, maxCols - 1)
            });
          }
        }
        return;
      }
      if (!inSheetData) return;
      if (name === "row") {
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        const parsedRow = attrs.r ? Number(attrs.r) : NaN;
        curRowIdx = Number.isInteger(parsedRow) && parsedRow > 0 ? parsedRow - 1 : nextRowIdx;
        nextRowIdx = curRowIdx + 1;
        nextColIdx = 0;
        inRow = !selfClosing;
        return;
      }
      if (!inRow) return;
      if (name === "c") {
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        cellRow = curRowIdx;
        cellCol = nextColIdx;
        if (attrs.r) {
          const parsedRef = parseCellRef(attrs.r);
          if (parsedRef) {
            cellRow = parsedRef.row;
            cellCol = parsedRef.col;
          }
        }
        nextColIdx = cellCol + 1;
        if (selfClosing) {
          inCell = false;
          return;
        }
        inCell = true;
        cellType = attrs.t || "";
        cellStyleIdx = attrs.s !== void 0 && attrs.s !== "" ? Number(attrs.s) : -1;
        inV = false;
        vValue = null;
        inIs = false;
        rPhDepth = 0;
        inT = false;
        isChunks = [];
        isLen = 0;
        return;
      }
      if (!inCell) return;
      if (name === "v" && !inIs) {
        if (selfClosing) vValue = "";
        else {
          inV = true;
          vStart = tagEnd;
        }
      } else if (name === "is") {
        if (!selfClosing) {
          inIs = true;
          rPhDepth = 0;
          inT = false;
          isChunks = [];
          isLen = 0;
        }
      } else if (inIs && name === "rPh" && !selfClosing) {
        rPhDepth++;
      } else if (inIs && rPhDepth === 0 && name === "t" && !selfClosing) {
        inT = true;
        tStart = tagEnd;
      }
    },
    (name, tagStart) => {
      if (name === "sheetData") {
        inSheetData = false;
        inRow = false;
        inCell = false;
        return;
      }
      if (name === "mergeCells") {
        inMergeCells = false;
        return;
      }
      if (name === "row") {
        inRow = false;
        inCell = false;
        return;
      }
      if (!inCell) return;
      if (name === "v" && inV) {
        vValue = xml.slice(vStart, tagStart);
        inV = false;
      } else if (name === "t" && inIs && rPhDepth === 0 && inT) {
        if (isLen <= maxCellChars) {
          const decoded = decodeXmlEntities(xml.slice(tStart, tagStart));
          const budget = maxCellChars + 1 - isLen;
          const part = decoded.length > budget ? decoded.slice(0, budget) : decoded;
          isChunks.push(part);
          isLen += part.length;
        }
        inT = false;
      } else if (name === "rPh" && rPhDepth > 0) {
        rPhDepth--;
      } else if (name === "is" && inIs) {
        inIs = false;
        inT = false;
        rPhDepth = 0;
      } else if (name === "c") {
        commitCell();
        inCell = false;
        inV = false;
        inIs = false;
      }
    }
  );
  for (const mg of merges) {
    if (mg.r1 <= storedMaxRow && mg.c1 <= storedMaxCol) {
      storedMaxRow = Math.min(maxRows - 1, Math.max(storedMaxRow, mg.r2));
      storedMaxCol = Math.min(maxCols - 1, Math.max(storedMaxCol, mg.c2));
    }
  }
  let rowCount = storedMaxRow >= 0 ? storedMaxRow + 1 : 0;
  let colCount = storedMaxCol >= 0 ? storedMaxCol + 1 : 0;
  if (rowCount > 0 && colCount > 0) {
    const slots = rowCount * colCount;
    if (slots > gridBudget.remaining) {
      const allowedRows = Math.floor(gridBudget.remaining / colCount);
      if (allowedRows < rowCount) {
        rowCount = Math.max(0, allowedRows);
        truncatedRows = true;
      }
      if (rowCount === 0 && gridBudget.remaining > 0) {
        colCount = Math.min(colCount, gridBudget.remaining);
        rowCount = 1;
        truncatedCols = true;
        truncatedRows = storedMaxRow > 0;
      }
    }
    gridBudget.remaining = Math.max(0, gridBudget.remaining - rowCount * colCount);
  }
  const rows = [];
  for (let r = 0; r < rowCount; r++) {
    const rCells = rowMap.get(r);
    const arr = new Array(colCount);
    for (let c = 0; c < colCount; c++) {
      arr[c] = rCells?.get(c) || null;
    }
    rows.push(arr);
  }
  const clippedMerges = [];
  if (rowCount > 0 && colCount > 0 && merges.length > 0) {
    const occupied = new Uint8Array(rowCount * colCount);
    for (const mg of merges) {
      if (mg.r1 >= rowCount || mg.c1 >= colCount) continue;
      const r2 = Math.min(mg.r2, rowCount - 1);
      const c2 = Math.min(mg.c2, colCount - 1);
      if (r2 === mg.r1 && c2 === mg.c1) continue;
      let conflict = false;
      for (let r = mg.r1; r <= r2 && !conflict; r++) {
        const base = r * colCount;
        for (let c = mg.c1; c <= c2; c++) {
          if (occupied[base + c]) {
            conflict = true;
            break;
          }
        }
      }
      if (conflict) continue;
      for (let r = mg.r1; r <= r2; r++) {
        const base = r * colCount;
        for (let c = mg.c1; c <= c2; c++) occupied[base + c] = 1;
      }
      clippedMerges.push({ r1: mg.r1, c1: mg.c1, r2, c2 });
    }
  }
  return {
    rows,
    colCount,
    totalRows: maxRowSeen >= 0 ? maxRowSeen + 1 : 0,
    totalCols: maxColSeen >= 0 ? maxColSeen + 1 : 0,
    truncatedRows,
    truncatedCols,
    merges: clippedMerges
  };
}
function parseXlsxBuffer(buf, limits = {}) {
  const maxSheets = limits.maxSheets ?? MAX_PREVIEW_SHEETS;
  const maxTotalCells = limits.maxTotalCells ?? MAX_PREVIEW_TOTAL_CELLS;
  const maxCellChars = limits.maxCellChars ?? MAX_CELL_TEXT_CHARS;
  const zip = readZipEntries(buf, limits);
  const { sheets: sheetDefs, date1904 } = parseWorkbookSheets(zip);
  if (!sheetDefs.length) {
    throw Object.assign(new Error("Workbook contains no worksheets"), { code: "NO_SHEETS" });
  }
  const sharedStrings = parseSharedStrings(zip.readEntryText("xl/sharedStrings.xml"), maxCellChars);
  const styles = parseStyles(zip.readEntryText("xl/styles.xml"));
  const gridBudget = { remaining: maxTotalCells };
  const truncatedSheets = sheetDefs.length > maxSheets;
  const parsedSheets = [];
  for (const def of sheetDefs.slice(0, maxSheets)) {
    const sheetXml = zip.readEntryText(def.target);
    if (!sheetXml) continue;
    const parsed = parseWorksheetXml(sheetXml, sharedStrings, styles, date1904, limits, gridBudget);
    parsedSheets.push({ name: def.name, ...parsed });
  }
  return {
    sheets: parsedSheets,
    totalSheets: sheetDefs.length,
    truncatedSheets
  };
}
function parseDelimitedBuffer(buf, delimiter = ",", limits = {}) {
  const maxRows = limits.maxRows ?? MAX_PREVIEW_ROWS;
  const maxCols = limits.maxCols ?? MAX_PREVIEW_COLS;
  const maxTotalCells = limits.maxTotalCells ?? MAX_PREVIEW_TOTAL_CELLS;
  const maxCellChars = limits.maxCellChars ?? MAX_CELL_TEXT_CHARS;
  const text = decodeTextBuffer(buf);
  const rows = [];
  let totalRows = 0;
  let totalCols = 0;
  let maxStoredCols = 0;
  let truncatedRows = false;
  let truncatedCols = false;
  let remainingSlots = maxTotalCells;
  let curRow = [];
  let field = "";
  let inQuotes = false;
  const commitRow = () => {
    curRow.push(field);
    field = "";
    totalRows++;
    if (curRow.length > totalCols) totalCols = curRow.length;
    const capCols = Math.min(curRow.length, maxCols);
    if (curRow.length > maxCols) truncatedCols = true;
    const nextCols = Math.max(capCols, maxStoredCols);
    const widenCost = Math.max(0, capCols - maxStoredCols) * rows.length;
    const addedSlots = Math.max(1, nextCols + widenCost);
    if (rows.length < maxRows && remainingSlots >= addedSlots) {
      const rowCells = new Array(capCols);
      for (let c = 0; c < capCols; c++) {
        const val = curRow[c];
        if (val === "") {
          rowCells[c] = null;
        } else {
          const clamped = clampCellText(val, maxCellChars);
          const isNumber = clamped.length <= 40 && /^-?\d+(?:\.\d+)?%?$/.test(clamped.trim());
          rowCells[c] = { text: clamped, isNumber };
        }
      }
      if (capCols > maxStoredCols) maxStoredCols = capCols;
      remainingSlots -= addedSlots;
      rows.push(rowCells);
    } else {
      truncatedRows = true;
    }
    curRow = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      curRow.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      commitRow();
    } else if (ch === "\n") {
      commitRow();
    } else {
      field += ch;
    }
  }
  if (field !== "" || curRow.length > 0) {
    commitRow();
  }
  for (let r = 0; r < rows.length; r++) {
    while (rows[r].length < maxStoredCols) rows[r].push(null);
  }
  while (rows.length > 0 && rows[rows.length - 1].every((c) => !c || c.text === "")) {
    rows.pop();
  }
  return {
    sheets: [{
      name: delimiter === "	" ? "TSV" : "CSV",
      rows,
      colCount: maxStoredCols,
      totalRows,
      totalCols,
      truncatedRows,
      truncatedCols,
      merges: []
    }],
    totalSheets: 1,
    truncatedSheets: false
  };
}
function parseSpreadsheetFile(fileName, buf, limits = {}) {
  const ext = import_node_path.default.extname(String(fileName || "")).toLowerCase();
  if (ext === ".csv" || ext === ".tsv") {
    if (buf.length > (limits.maxCsvBytes ?? MAX_CSV_PREVIEW_BYTES)) {
      return { errorReason: `\u8BE5\u8868\u683C\u6587\u4EF6\u8F83\u5927\uFF08${formatBytes(buf.length)}\uFF09\uFF0C\u5DF2\u8D85\u8FC7\u5728\u7EBF\u9884\u89C8\u4E0A\u9650\uFF088 MB\uFF09\uFF0C\u8BF7\u76F4\u63A5\u4E0B\u8F7D\u539F\u6587\u4EF6\u67E5\u770B\u3002` };
    }
    return { parsed: parseDelimitedBuffer(buf, ext === ".tsv" ? "	" : ",", limits) };
  }
  if (buf.length > (limits.maxExcelBytes ?? MAX_EXCEL_PREVIEW_BYTES)) {
    return { errorReason: `\u8BE5 Excel \u6587\u4EF6\u8F83\u5927\uFF08${formatBytes(buf.length)}\uFF09\uFF0C\u5DF2\u8D85\u8FC7\u5728\u7EBF\u9884\u89C8\u4E0A\u9650\uFF0816 MB\uFF09\uFF0C\u8BF7\u76F4\u63A5\u4E0B\u8F7D\u539F\u6587\u4EF6\u67E5\u770B\u3002` };
  }
  if (isOle2Container(buf)) {
    if (ext === ".xls") {
      return { errorReason: "\u8BE5\u6587\u4EF6\u4E3A\u65E7\u7248\u4E8C\u8FDB\u5236 .xls\uFF08Excel 97-2003\uFF09\u683C\u5F0F\uFF0C\u6682\u4E0D\u652F\u6301\u5728\u7EBF\u9884\u89C8\uFF0C\u8BF7\u70B9\u51FB\u300C\u4E0B\u8F7D\u539F\u6587\u4EF6\u300D\u4F7F\u7528 Excel / WPS \u6253\u5F00\u3002" };
    }
    return { errorReason: "\u8BE5 Excel \u6587\u4EF6\u5DF2\u52A0\u5BC6\u53D7\u4FDD\u62A4\uFF08\u6216\u4E3A\u65E7\u7248\u4E8C\u8FDB\u5236\u683C\u5F0F\uFF09\uFF0C\u65E0\u6CD5\u5728\u7EBF\u9884\u89C8\uFF0C\u8BF7\u4E0B\u8F7D\u539F\u6587\u4EF6\u540E\u4F7F\u7528\u672C\u5730\u8F6F\u4EF6\u6253\u5F00\u3002" };
  }
  if (isZipSignature(buf)) {
    try {
      return { parsed: parseXlsxBuffer(buf, limits) };
    } catch (err) {
      if (err?.code === "ENCRYPTED") {
        return { errorReason: "\u8BE5 Excel \u6587\u4EF6\u5DF2\u52A0\u5BC6\u53D7\u4FDD\u62A4\uFF0C\u65E0\u6CD5\u5728\u7EBF\u9884\u89C8\uFF0C\u8BF7\u4E0B\u8F7D\u539F\u6587\u4EF6\u540E\u6253\u5F00\u3002" };
      }
      if (err?.code === "PREVIEW_LIMIT") {
        return { errorReason: "\u8BE5 Excel \u5185\u90E8\u5DE5\u4F5C\u8868\u6570\u636E\u4F53\u79EF\u8D85\u8FC7\u5728\u7EBF\u9884\u89C8\u5B89\u5168\u4E0A\u9650\uFF0C\u8BF7\u76F4\u63A5\u4E0B\u8F7D\u539F\u6587\u4EF6\u67E5\u770B\u3002" };
      }
      return { errorReason: "\u8BE5 Excel \u6587\u4EF6\u7ED3\u6784\u6682\u65E0\u6CD5\u5728\u7EBF\u89E3\u6790\uFF0C\u8BF7\u70B9\u51FB\u300C\u4E0B\u8F7D\u539F\u6587\u4EF6\u300D\u4F7F\u7528\u672C\u5730\u8F6F\u4EF6\u6253\u5F00\u3002" };
    }
  }
  if (ext === ".xls" && !buf.includes(0)) {
    const sample = decodeTextBuffer(buf.subarray(0, Math.min(buf.length, 4096))).trimStart();
    if (sample && !/^<(?:!doctype|html|table|xml|\?xml)/i.test(sample)) {
      const delimiter = sample.includes("	") ? "	" : ",";
      return { parsed: parseDelimitedBuffer(buf, delimiter, limits) };
    }
    return { errorReason: "\u8BE5 .xls \u6587\u4EF6\u683C\u5F0F\u6682\u4E0D\u652F\u6301\u76F4\u63A5\u5728\u7EBF\u9884\u89C8\uFF0C\u8BF7\u70B9\u51FB\u300C\u4E0B\u8F7D\u539F\u6587\u4EF6\u300D\u4F7F\u7528\u672C\u5730\u8F6F\u4EF6\u6253\u5F00\u3002" };
  }
  return { errorReason: "\u8BE5\u8868\u683C\u6587\u4EF6\u683C\u5F0F\u5F02\u5E38\u6216\u4E0D\u53D7\u652F\u6301\uFF0C\u8BF7\u70B9\u51FB\u300C\u4E0B\u8F7D\u539F\u6587\u4EF6\u300D\u4F7F\u7528\u672C\u5730\u8F6F\u4EF6\u6253\u5F00\u3002" };
}
var PREVIEW_CSS = `
*{box-sizing:border-box}
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#ffffff;--surface:#f8fafc;--text:#1b1f23;--muted:#5c6570;--border:#dde2e8;--grid-border:#e5e9ef;--header-bg:#f0f3f7;--row1-bg:#eef5ff;--row1-fg:#0d3b66;--accent:#1677ff;--accent-hover:#0958d9;--warn-bg:#fff8e6;--warn-fg:#8a5a00;--warn-border:#f2d28b;--excel-bg:#e6f4ea;--excel-fg:#137333;--md-bg:#e8f0fe;--md-fg:#1967d2;--code-bg:#f0f4f8;--hover:#f5f8fc}
@media(prefers-color-scheme:dark){:root{--bg:#121417;--card:#1c2026;--surface:#181c22;--text:#e6edf3;--muted:#8b949e;--border:#30363d;--grid-border:#2b313a;--header-bg:#222730;--row1-bg:#19283d;--row1-fg:#a5d6ff;--accent:#4493f8;--accent-hover:#6cb6ff;--warn-bg:#2d2410;--warn-fg:#f2cc60;--warn-border:#6e5415;--excel-bg:#163522;--excel-fg:#7ee787;--md-bg:#182b49;--md-fg:#79c0ff;--code-bg:#22272e;--hover:#212730}}
html,body{margin:0;padding:0;height:100%;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--text);line-height:1.5}
.app{display:flex;flex-direction:column;height:100vh}
.topbar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;background:var(--card);border-bottom:1px solid var(--border);flex-wrap:wrap}
.title-wrap{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 260px}
.badge{flex:none;font-size:11px;font-weight:700;padding:3px 8px;border-radius:6px;letter-spacing:.3px}
.badge-excel{background:var(--excel-bg);color:var(--excel-fg)}
.badge-md{background:var(--md-bg);color:var(--md-fg)}
.title-meta{min-width:0}
.file-title{font-weight:650;font-size:15px;word-break:break-all}
.sub-meta{font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:6px 12px}
.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.search-input{padding:7px 11px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);font:inherit;font-size:13px;width:210px;max-width:100%}
.match-stat{font-size:12px;color:var(--muted);white-space:nowrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 14px;border-radius:8px;border:1px solid var(--border);background:var(--card);color:var(--text);font:inherit;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn-primary{background:var(--accent);border-color:var(--accent);color:#fff}
.btn-primary:hover{background:var(--accent-hover)}
.banner{flex:none;padding:8px 18px;font-size:12.5px;border-bottom:1px solid var(--border);background:var(--surface);color:var(--muted)}
.banner-warn{background:var(--warn-bg);color:var(--warn-fg);border-bottom-color:var(--warn-border)}
.tabs{flex:none;display:flex;align-items:center;gap:4px;padding:8px 16px 0;background:var(--surface);border-bottom:1px solid var(--border);overflow-x:auto}
.tab{flex:none;padding:7px 14px;border:1px solid transparent;border-bottom:none;border-radius:8px 8px 0 0;background:transparent;color:var(--muted);font:inherit;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}
.tab:hover{color:var(--text);background:var(--hover)}
.tab.active{background:var(--card);color:var(--accent);border-color:var(--border);position:relative;top:1px}
.tab-count{font-size:11px;font-weight:500;opacity:.75;margin-left:5px}
.sheet-pane{flex:1;overflow:auto;background:var(--card)}
.sheet-pane[hidden]{display:none}
table.grid{border-collapse:separate;border-spacing:0;width:max-content;min-width:100%;font-size:13px}
table.grid th,table.grid td{border-right:1px solid var(--grid-border);border-bottom:1px solid var(--grid-border);padding:6px 10px;vertical-align:top;max-width:420px;white-space:pre-wrap;word-break:break-word}
table.grid thead th{position:sticky;top:0;z-index:2;background:var(--header-bg);color:var(--muted);font-weight:600;text-align:center;font-size:12px;user-select:none}
table.grid thead th.corner{left:0;z-index:3;width:44px;min-width:44px}
table.grid tbody th.rownum{position:sticky;left:0;z-index:1;background:var(--header-bg);color:var(--muted);font-weight:500;text-align:right;font-size:12px;width:44px;min-width:44px;user-select:none}
table.grid tbody tr:nth-child(even) td{background:var(--surface)}
table.grid tbody tr.first-row td{background:var(--row1-bg);color:var(--row1-fg);font-weight:600}
table.grid tbody tr:hover td{background:var(--hover)}
table.grid td.num{text-align:right;font-variant-numeric:tabular-nums}
table.grid td{cursor:copy}
.empty-state{padding:56px 20px;text-align:center;color:var(--muted)}
.fallback-card{max-width:520px;margin:56px auto;padding:28px 24px;background:var(--card);border:1px solid var(--border);border-radius:14px;text-align:center}
.fallback-card h2{margin:0 0 10px;font-size:18px}
.fallback-card p{margin:0 0 20px;color:var(--muted);font-size:14px}
.toast{position:fixed;right:18px;bottom:18px;padding:8px 14px;border-radius:8px;background:rgba(27,31,35,.92);color:#fff;font-size:12.5px;opacity:0;pointer-events:none;transition:opacity .18s}
.toast.show{opacity:1}
@media(max-width:640px){.topbar{padding:10px 12px}.search-input{width:150px}}
`;
function computeVerticalMergeGroups(rowCount, merges) {
  const rowGroup = new Int32Array(rowCount).fill(-1);
  const intervals = [];
  for (const mg of merges || []) {
    if (mg.r2 > mg.r1) intervals.push([mg.r1, mg.r2]);
  }
  if (!intervals.length) return rowGroup;
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let groupId = 0;
  let curStart = intervals[0][0];
  let curEnd = intervals[0][1];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i];
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      for (let r = curStart; r <= curEnd && r < rowCount; r++) rowGroup[r] = groupId;
      groupId++;
      curStart = s;
      curEnd = e;
    }
  }
  for (let r = curStart; r <= curEnd && r < rowCount; r++) rowGroup[r] = groupId;
  return rowGroup;
}
function buildSheetTableHtml(sheet, htmlBudget) {
  if (!sheet.rows.length || sheet.colCount <= 0) {
    const emptyHtml = `<div class="empty-state">\u5F53\u524D\u5DE5\u4F5C\u8868\u300C${escapeHtml(clampCellText(sheet.name, MAX_SHEET_NAME_CHARS))}\u300D\u4E3A\u7A7A\u3002</div>`;
    htmlBudget.remaining -= Buffer.byteLength(emptyHtml, "utf8");
    if (htmlBudget.remaining < 0) return { html: "", overflow: true };
    return { html: emptyHtml, overflow: false };
  }
  const rowCount = sheet.rows.length;
  const colCount = sheet.colCount;
  const anchorMap = /* @__PURE__ */ new Map();
  const covered = new Uint8Array(rowCount * colCount);
  for (const mg of sheet.merges || []) {
    const rowspan = mg.r2 - mg.r1 + 1;
    const colspan = mg.c2 - mg.c1 + 1;
    if (rowspan === 1 && colspan === 1) continue;
    anchorMap.set(mg.r1 * colCount + mg.c1, { rowspan, colspan });
    for (let r = mg.r1; r <= mg.r2; r++) {
      const base = r * colCount;
      for (let c = mg.c1; c <= mg.c2; c++) {
        if (r === mg.r1 && c === mg.c1) continue;
        covered[base + c] = 1;
      }
    }
  }
  const hasRow1MultiRowMerge = (sheet.merges || []).some((mg) => mg.r1 === 0 && mg.r2 > 0);
  const rowGroups = computeVerticalMergeGroups(rowCount, sheet.merges);
  const headCols = [];
  for (let c = 0; c < colCount; c++) {
    headCols.push(`<th>${indexToColLetter(c)}</th>`);
  }
  const bodyRows = [];
  for (let r = 0; r < rowCount; r++) {
    const row = sheet.rows[r];
    const base = r * colCount;
    const tds = [];
    for (let c = 0; c < colCount; c++) {
      const idx = base + c;
      if (covered[idx]) continue;
      const cell = row[c];
      const span = anchorMap.get(idx);
      const attrs = [];
      if (cell?.isNumber) attrs.push(`class="num"`);
      if (span?.rowspan > 1) attrs.push(`rowspan="${span.rowspan}"`);
      if (span?.colspan > 1) attrs.push(`colspan="${span.colspan}"`);
      const attrStr = attrs.length ? " " + attrs.join(" ") : "";
      tds.push(`<td${attrStr}>${cell ? escapeHtml(cell.text) : ""}</td>`);
    }
    const trAttrs = [];
    if (r === 0 && !hasRow1MultiRowMerge) trAttrs.push(`class="first-row"`);
    if (rowGroups[r] >= 0) trAttrs.push(`data-mg="${rowGroups[r]}"`);
    const trAttrStr = trAttrs.length ? " " + trAttrs.join(" ") : "";
    const rowHtml = `<tr${trAttrStr}><th class="rownum">${r + 1}</th>${tds.join("")}</tr>`;
    htmlBudget.remaining -= Buffer.byteLength(rowHtml, "utf8");
    if (htmlBudget.remaining < 0) return { html: "", overflow: true };
    bodyRows.push(rowHtml);
  }
  return {
    html: `<table class="grid"><thead><tr><th class="corner">#</th>${headCols.join("")}</tr></thead><tbody>${bodyRows.join("")}</tbody></table>`,
    overflow: false
  };
}
function renderSpreadsheetPreviewPage({ fileName, bytes, note, expiresAt, now, downloadHref, parsed, errorReason, maxHtmlBytes = MAX_PREVIEW_HTML_BYTES }) {
  const ext = import_node_path.default.extname(String(fileName || "")).toLowerCase().replace(/^\./, "").toUpperCase() || "EXCEL";
  const metaParts = [formatBytes(bytes), formatRemaining(expiresAt, now)];
  const warnings = [];
  let effectiveError = errorReason || "";
  let panesHtml = "";
  let tabsHtml = "";
  const safeSheetName = (name) => clampCellText(String(name || ""), MAX_SHEET_NAME_CHARS);
  if (!effectiveError && parsed?.sheets?.length) {
    metaParts.push(`\u5171 ${parsed.totalSheets} \u4E2A\u5DE5\u4F5C\u8868`);
    if (parsed.truncatedSheets) warnings.push(`\u4EC5\u5C55\u793A\u524D ${parsed.sheets.length} \u4E2A\u5DE5\u4F5C\u8868\uFF08\u5171 ${parsed.totalSheets} \u4E2A\uFF09`);
    const truncRowsSheets = parsed.sheets.filter((s) => s.truncatedRows).map((s) => `${safeSheetName(s.name)}\uFF08\u5C55\u793A\u524D ${s.rows.length} / \u5171 ${s.totalRows} \u884C\uFF09`);
    if (truncRowsSheets.length) warnings.push(`\u90E8\u5206\u5DE5\u4F5C\u8868\u884C\u6570\u8D85\u8FC7\u9884\u89C8\u4E0A\u9650\uFF1A${truncRowsSheets.slice(0, 3).join("\u3001")}${truncRowsSheets.length > 3 ? " \u7B49" : ""}`);
    const truncColsSheets = parsed.sheets.filter((s) => s.truncatedCols).map((s) => safeSheetName(s.name));
    if (truncColsSheets.length) warnings.push(`\u90E8\u5206\u5DE5\u4F5C\u8868\u5217\u6570\u8D85\u8FC7 ${MAX_PREVIEW_COLS} \u5217\u9884\u89C8\u4E0A\u9650\uFF1A${truncColsSheets.slice(0, 3).join("\u3001")}`);
    tabsHtml = parsed.sheets.map(
      (s, idx) => `<button type="button" class="tab${idx === 0 ? " active" : ""}" data-tab="${idx}">${escapeHtml(safeSheetName(s.name))}<span class="tab-count">${s.totalRows}\u884C</span></button>`
    ).join("");
    const chromeBytes = Buffer.byteLength(tabsHtml, "utf8") + Buffer.byteLength(warnings.join("\uFF1B"), "utf8") * 2;
    const htmlBudget = { remaining: maxHtmlBytes - chromeBytes };
    if (htmlBudget.remaining < 0) {
      effectiveError = "\u8BE5\u8868\u683C\u5728\u7EBF\u9884\u89C8\u6E32\u67D3\u5185\u5BB9\u8D85\u8FC7\u5B89\u5168\u4E0A\u9650\uFF0C\u8BF7\u70B9\u51FB\u300C\u4E0B\u8F7D\u539F\u6587\u4EF6\u300D\u4F7F\u7528\u672C\u5730\u8F6F\u4EF6\u6253\u5F00\u3002";
    } else {
      const paneParts = [];
      for (let idx = 0; idx < parsed.sheets.length; idx++) {
        const built = buildSheetTableHtml(parsed.sheets[idx], htmlBudget);
        if (built.overflow) {
          effectiveError = "\u8BE5\u8868\u683C\u5728\u7EBF\u9884\u89C8\u6E32\u67D3\u5185\u5BB9\u8D85\u8FC7\u5B89\u5168\u4E0A\u9650\uFF0C\u8BF7\u70B9\u51FB\u300C\u4E0B\u8F7D\u539F\u6587\u4EF6\u300D\u4F7F\u7528\u672C\u5730\u8F6F\u4EF6\u6253\u5F00\u3002";
          break;
        }
        paneParts.push(`<section class="sheet-pane" data-pane="${idx}"${idx === 0 ? "" : " hidden"}>${built.html}</section>`);
      }
      if (!effectiveError) panesHtml = paneParts.join("");
    }
  }
  const noteHtml = note ? `<div class="banner">\u5907\u6CE8\uFF1A${escapeHtml(note)}</div>` : "";
  const warnHtml = !effectiveError && warnings.length ? `<div class="banner banner-warn">\u5728\u7EBF\u9884\u89C8\u63D0\u793A\uFF1A${escapeHtml(warnings.join("\uFF1B"))}\u3002\u5982\u9700\u5B8C\u6574\u6570\u636E\u8BF7\u70B9\u51FB\u53F3\u4E0A\u89D2\u300C\u4E0B\u8F7D\u539F\u6587\u4EF6\u300D\u3002</div>` : "";
  let contentHtml;
  let searchControls = "";
  if (effectiveError || !parsed?.sheets?.length) {
    const msg = effectiveError || "\u672A\u5728\u5DE5\u4F5C\u7C3F\u4E2D\u627E\u5230\u53EF\u5C55\u793A\u7684\u6570\u636E\u8868\uFF0C\u8BF7\u76F4\u63A5\u4E0B\u8F7D\u539F\u6587\u4EF6\u67E5\u770B\u3002";
    contentHtml = `<div class="sheet-pane"><div class="fallback-card"><h2>\u6682\u4E0D\u652F\u6301\u5728\u7EBF\u9884\u89C8\u6B64\u8868\u683C</h2><p>${escapeHtml(msg)}</p><a class="btn btn-primary" href="${escapeHtml(downloadHref)}" download="${escapeHtml(fileName)}">\u4E0B\u8F7D\u539F\u6587\u4EF6\uFF08${escapeHtml(formatBytes(bytes))}\uFF09</a></div></div>`;
  } else {
    searchControls = `<input id="grid-search" class="search-input" type="search" placeholder="\u7B5B\u9009\u5F53\u524D\u5DE5\u4F5C\u8868\u5185\u5BB9..." aria-label="\u7B5B\u9009\u8868\u683C"><span id="match-stat" class="match-stat"></span>`;
    contentHtml = `<div class="tabs" role="tablist">${tabsHtml}</div>${panesHtml}`;
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(fileName)} \xB7 \u5728\u7EBF\u9884\u89C8</title><style>${PREVIEW_CSS}</style></head>
<body><div class="app">
<header class="topbar">
<div class="title-wrap">
<span class="badge badge-excel">${escapeHtml(ext)}</span>
<div class="title-meta">
<div class="file-title">${escapeHtml(fileName)}</div>
<div class="sub-meta">${metaParts.map((p) => `<span>${escapeHtml(p)}</span>`).join("")}</div>
</div>
</div>
<div class="actions">
${searchControls}
<a class="btn btn-primary" href="${escapeHtml(downloadHref)}" download="${escapeHtml(fileName)}">\u4E0B\u8F7D\u539F\u6587\u4EF6</a>
</div>
</header>
${noteHtml}
${warnHtml}
${contentHtml}
</div>
<div id="toast" class="toast" role="status" aria-live="polite"></div>
<script>
(function(){
  var activeIdx=0;
  var tabs=document.querySelectorAll('.tab');
  var panes=document.querySelectorAll('.sheet-pane[data-pane]');
  var search=document.getElementById('grid-search');
  var stat=document.getElementById('match-stat');
  var toast=document.getElementById('toast');
  var toastTimer=null;
  function showToast(msg){
    if(!toast)return;
    toast.textContent=msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(function(){toast.classList.remove('show');},1500);
  }
  function applyFilter(){
    if(!search)return;
    var q=(search.value||'').trim().toLowerCase();
    var pane=document.querySelector('.sheet-pane[data-pane="'+activeIdx+'"]');
    if(!pane){if(stat)stat.textContent='';return;}
    var rows=pane.querySelectorAll('tbody tr');
    var shown=0,total=rows.length;
    if(!q){
      rows.forEach(function(tr){tr.style.display='';});
      if(stat)stat.textContent='';
      return;
    }
    var matchedGroups={};
    var rowHits=new Array(rows.length);
    rows.forEach(function(tr,idx){
      var txt=(tr.textContent||'').toLowerCase();
      var hit=txt.indexOf(q)>=0;
      rowHits[idx]=hit;
      if(hit){
        shown++;
        var mg=tr.getAttribute('data-mg');
        if(mg!==null)matchedGroups[mg]=true;
      }
    });
    rows.forEach(function(tr,idx){
      var mg=tr.getAttribute('data-mg');
      var keep=rowHits[idx]||(idx===0&&tr.classList.contains('first-row'))||(mg!==null&&matchedGroups[mg]);
      tr.style.display=keep?'':'none';
    });
    if(stat)stat.textContent='\u5339\u914D '+shown+' / '+total+' \u884C';
  }
  tabs.forEach(function(btn){
    btn.addEventListener('click',function(){
      activeIdx=Number(btn.getAttribute('data-tab'))||0;
      tabs.forEach(function(t){t.classList.toggle('active',Number(t.getAttribute('data-tab'))===activeIdx);});
      panes.forEach(function(p){p.hidden=Number(p.getAttribute('data-pane'))!==activeIdx;});
      applyFilter();
    });
  });
  if(search)search.addEventListener('input',applyFilter);
  document.addEventListener('click',function(e){
    var td=e.target&&e.target.closest?e.target.closest('table.grid td'):null;
    if(!td)return;
    var val=(td.textContent||'').trim();
    if(!val)return;
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(val).then(function(){showToast('\u5DF2\u590D\u5236\u5355\u5143\u683C\u5185\u5BB9');},function(){});
    }else{
      try{
        var ta=document.createElement('textarea');
        ta.value=val;ta.style.position='fixed';ta.style.opacity='0';
        document.body.appendChild(ta);ta.select();document.execCommand('copy');
        document.body.removeChild(ta);showToast('\u5DF2\u590D\u5236\u5355\u5143\u683C\u5185\u5BB9');
      }catch(err){}
    }
  });
})();
</script></body></html>`;
}
function sanitizeHref(raw) {
  const trimmed = String(raw || "").trim();
  if (/^(?:https?:\/\/|mailto:|#)/i.test(trimmed)) return trimmed;
  return "";
}
function applyDelimitedTag(str, delim, openTag, closeTag) {
  const dLen = delim.length;
  let out = "";
  let pos = 0;
  while (pos < str.length) {
    const start = str.indexOf(delim, pos);
    if (start < 0) {
      out += str.slice(pos);
      break;
    }
    const end = str.indexOf(delim, start + dLen);
    if (end < 0) {
      out += str.slice(pos);
      break;
    }
    if (end === start + dLen) {
      out += str.slice(pos, end + dLen);
      pos = end + dLen;
      continue;
    }
    out += str.slice(pos, start) + openTag + str.slice(start + dLen, end) + closeTag;
    pos = end + dLen;
  }
  return out;
}
function applyEmphasis(escapedText) {
  let s = applyDelimitedTag(escapedText, "***", "<strong><em>", "</em></strong>");
  s = applyDelimitedTag(s, "**", "<strong>", "</strong>");
  s = applyDelimitedTag(s, "~~", "<del>", "</del>");
  s = applyDelimitedTag(s, "*", "<em>", "</em>");
  return s;
}
function renderMarkdownSegment(segment) {
  const escaped = escapeHtml(segment);
  const linkSlots = [];
  let withPlaceholders = "";
  let pos = 0;
  const len = escaped.length;
  let nextOpenB = -1;
  let nextCloseB = -1;
  let nextCloseP = -1;
  let nextSpace = -1;
  let noMoreCloseB = false;
  let noMoreCloseP = false;
  let noMoreSpace = false;
  const findNextSpace = (from) => {
    if (noMoreSpace) return -1;
    if (nextSpace >= from) return nextSpace;
    for (let k = Math.max(from, nextSpace + 1); k < len; k++) {
      if (escaped.charCodeAt(k) <= 32) {
        nextSpace = k;
        return k;
      }
    }
    noMoreSpace = true;
    nextSpace = -1;
    return -1;
  };
  while (pos < len) {
    const openB = nextOpenB >= pos ? nextOpenB : escaped.indexOf("[", pos);
    if (openB < 0) {
      withPlaceholders += escaped.slice(pos);
      break;
    }
    if (noMoreCloseB) {
      withPlaceholders += escaped.slice(pos);
      break;
    }
    if (nextCloseB <= openB) {
      nextCloseB = escaped.indexOf("]", openB + 1);
      if (nextCloseB < 0) {
        noMoreCloseB = true;
        withPlaceholders += escaped.slice(pos);
        break;
      }
    }
    const closeB = nextCloseB;
    if (nextOpenB <= openB) {
      nextOpenB = escaped.indexOf("[", openB + 1);
    }
    if (nextOpenB >= 0 && nextOpenB < closeB) {
      withPlaceholders += escaped.slice(pos, nextOpenB);
      pos = nextOpenB;
      continue;
    }
    if (closeB + 1 < len && escaped.charCodeAt(closeB + 1) === 40 && !noMoreCloseP) {
      if (nextCloseP < closeB + 2) {
        nextCloseP = escaped.indexOf(")", closeB + 2);
        if (nextCloseP < 0) {
          noMoreCloseP = true;
        }
      }
      const closeP = nextCloseP;
      if (closeP >= closeB + 2) {
        const urlStart = closeB + 2;
        const urlLen = closeP - urlStart;
        const labelLen = closeB - openB - 1;
        const wsIdx = findNextSpace(urlStart);
        const hasWs = wsIdx >= urlStart && wsIdx < closeP;
        if (labelLen > 0 && urlLen > 0 && urlLen <= 4096 && !hasWs) {
          const rawLabel = escaped.slice(openB + 1, closeB);
          const rawUrl = escaped.slice(urlStart, closeP);
          const unescapedUrl = rawUrl.replace(/&amp;/g, "&");
          const safeUrl = sanitizeHref(unescapedUrl);
          const formattedLabel = applyEmphasis(rawLabel);
          const slotIdx = linkSlots.length;
          linkSlots.push(
            safeUrl ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${formattedLabel}</a>` : formattedLabel
          );
          withPlaceholders += escaped.slice(pos, openB) + `\0L${slotIdx}\0`;
          pos = closeP + 1;
          continue;
        }
      }
    }
    withPlaceholders += escaped.slice(pos, closeB + 1);
    pos = closeB + 1;
  }
  let formatted = applyEmphasis(withPlaceholders);
  if (linkSlots.length > 0) {
    formatted = formatted.replace(/\x00L(\d+)\x00/g, (_, idx) => linkSlots[Number(idx)] ?? "");
  }
  return formatted;
}
function renderInlineMarkdown(text) {
  const clean2 = String(text || "").replace(/\x00/g, "");
  let out = "";
  let pos = 0;
  while (pos < clean2.length) {
    const tick = clean2.indexOf("`", pos);
    if (tick < 0) {
      out += renderMarkdownSegment(clean2.slice(pos));
      break;
    }
    const closeTick = clean2.indexOf("`", tick + 1);
    if (closeTick < 0) {
      out += renderMarkdownSegment(clean2.slice(pos));
      break;
    }
    if (tick > pos) out += renderMarkdownSegment(clean2.slice(pos, tick));
    if (closeTick === tick + 1) {
      out += "``";
    } else {
      out += `<code>${escapeHtml(clean2.slice(tick + 1, closeTick))}</code>`;
    }
    pos = closeTick + 1;
  }
  return out;
}
function isTableSeparatorLine(line) {
  const t = line.trim();
  if (!t.includes("|")) return false;
  const cells = t.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  return cells.length >= 1 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}
function splitTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}
function renderMarkdownToSafeHtml(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fenceMatch = /^```([A-Za-z0-9_-]*)\s*$/.exec(line);
    if (fenceMatch) {
      const codeLines = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^(?:---+|\*\*\*+|___+)\s*$/.test(line.trim())) {
      out.push("<hr>");
      i++;
      continue;
    }
    const hMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (hMatch) {
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${renderInlineMarkdown(hMatch[2].trim())}</h${lvl}>`);
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote>${qLines.map(renderInlineMarkdown).join("<br>")}</blockquote>`);
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableRow(line);
      const aligns = splitTableRow(lines[i + 1]).map(
        (c) => c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left"
      );
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      const thHtml = headers.map((h, idx) => `<th style="text-align:${aligns[idx] || "left"}">${renderInlineMarkdown(h)}</th>`).join("");
      const tbHtml = bodyRows.map((r) => `<tr>${headers.map((_, idx) => `<td style="text-align:${aligns[idx] || "left"}">${renderInlineMarkdown(r[idx] || "")}</td>`).join("")}</tr>`).join("");
      out.push(`<div class="md-table-wrap"><table><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table></div>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const rawItem = lines[i].replace(/^\s*[-*+]\s+/, "");
        const task = /^\[([ xX])\]\s+(.*)$/.exec(rawItem);
        if (task) {
          const checked = task[1].toLowerCase() === "x";
          items.push(`<li class="task"><input type="checkbox" disabled${checked ? " checked" : ""}> ${renderInlineMarkdown(task[2])}</li>`);
        } else {
          items.push(`<li>${renderInlineMarkdown(rawItem)}</li>`);
        }
        i++;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }
    const pLines = [];
    while (i < lines.length && lines[i].trim() && !/^```/.test(lines[i]) && !/^#{1,6}\s+/.test(lines[i]) && !/^>\s?/.test(lines[i]) && !/^\s*[-*+]\s+/.test(lines[i]) && !/^\s*\d+\.\s+/.test(lines[i]) && !/^(?:---+|\*\*\*+|___+)\s*$/.test(lines[i].trim())) {
      if (lines[i].includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) break;
      pLines.push(lines[i]);
      i++;
    }
    out.push(`<p>${pLines.map(renderInlineMarkdown).join("<br>")}</p>`);
  }
  return out.join("\n");
}
var MARKDOWN_EXTRA_CSS = `
.md-wrap{flex:1;overflow:auto;padding:24px 16px}
.md-doc{max-width:860px;margin:0 auto;padding:28px 32px;background:var(--card);border:1px solid var(--border);border-radius:14px;font-size:15px;line-height:1.72}
.md-doc h1,.md-doc h2,.md-doc h3,.md-doc h4{margin:1.3em 0 .5em;line-height:1.3}
.md-doc h1{font-size:24px;padding-bottom:8px;border-bottom:1px solid var(--border);margin-top:0}
.md-doc h2{font-size:20px;padding-bottom:6px;border-bottom:1px solid var(--border)}
.md-doc h3{font-size:17px}
.md-doc p{margin:.75em 0}
.md-doc a{color:var(--accent);text-decoration:none}
.md-doc a:hover{text-decoration:underline}
.md-doc code{padding:2px 6px;border-radius:5px;background:var(--code-bg);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.9em}
.md-doc pre{padding:14px 16px;border-radius:10px;background:var(--code-bg);overflow-x:auto;line-height:1.5}
.md-doc pre code{padding:0;background:transparent;font-size:13px}
.md-doc blockquote{margin:1em 0;padding:6px 14px;border-left:4px solid var(--accent);background:var(--surface);color:var(--muted);border-radius:0 8px 8px 0}
.md-doc ul,.md-doc ol{padding-left:22px;margin:.75em 0}
.md-doc li.task{list-style:none;margin-left:-18px}
.md-doc hr{border:none;border-top:1px solid var(--border);margin:20px 0}
.md-table-wrap{overflow-x:auto;margin:1em 0}
.md-doc table{border-collapse:collapse;width:100%;font-size:14px}
.md-doc th,.md-doc td{border:1px solid var(--border);padding:7px 11px}
.md-doc th{background:var(--header-bg);font-weight:600}
@media(max-width:640px){.md-wrap{padding:12px 8px}.md-doc{padding:18px 16px}}
`;
function renderMarkdownPreviewPage({ fileName, bytes, note, expiresAt, now, downloadHref, buf }) {
  const metaParts = [formatBytes(bytes), formatRemaining(expiresAt, now)];
  const noteHtml = note ? `<div class="banner">\u5907\u6CE8\uFF1A${escapeHtml(note)}</div>` : "";
  let bodyHtml;
  if (!buf || bytes > MAX_MARKDOWN_PREVIEW_BYTES || buf.length > MAX_MARKDOWN_PREVIEW_BYTES) {
    bodyHtml = `<div class="fallback-card"><h2>\u6587\u6863\u8FC7\u5927\uFF0C\u6682\u4E0D\u5728\u7EBF\u6E32\u67D3</h2><p>\u8BE5 Markdown \u6587\u4EF6\u4E3A ${escapeHtml(formatBytes(bytes))}\uFF0C\u8D85\u8FC7\u5728\u7EBF\u6E32\u67D3\u4E0A\u9650\uFF082 MB\uFF09\uFF0C\u8BF7\u4E0B\u8F7D\u539F\u6587\u4EF6\u67E5\u770B\u3002</p><a class="btn btn-primary" href="${escapeHtml(downloadHref)}" download="${escapeHtml(fileName)}">\u4E0B\u8F7D\u539F\u6587\u4EF6</a></div>`;
  } else {
    const text = decodeTextBuffer(buf);
    bodyHtml = `<article class="md-doc">${renderMarkdownToSafeHtml(text)}</article>`;
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(fileName)} \xB7 \u5728\u7EBF\u9884\u89C8</title><style>${PREVIEW_CSS}${MARKDOWN_EXTRA_CSS}</style></head>
<body><div class="app">
<header class="topbar">
<div class="title-wrap">
<span class="badge badge-md">MD</span>
<div class="title-meta">
<div class="file-title">${escapeHtml(fileName)}</div>
<div class="sub-meta">${metaParts.map((p) => `<span>${escapeHtml(p)}</span>`).join("")}</div>
</div>
</div>
<div class="actions">
<a class="btn btn-primary" href="${escapeHtml(downloadHref)}" download="${escapeHtml(fileName)}">\u4E0B\u8F7D\u539F\u6587\u4EF6</a>
</div>
</header>
${noteHtml}
<main class="md-wrap">${bodyHtml}</main>
</div></body></html>`;
}

// src/lan-server.mjs
var GROUP_ID_RE2 = /^[A-Za-z0-9_-]{1,160}$/;
var FILE_ID_RE = /^[a-f0-9]{24}$/;
var GROUP_TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
var PICKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var PICKUP_RE = /^[A-Z0-9]{8}$/;
var MAX_FILES_PER_GROUP = 200;
var MAX_BYTES_PER_GROUP = 1024 * 1024 * 1024;
var MAX_FILES_TOTAL = 1e3;
var MAX_BYTES_TOTAL = 4 * 1024 * 1024 * 1024;
var MAX_PERMANENT_FILES_PER_GROUP = 1e3;
var MAX_PERMANENT_BYTES_PER_GROUP = 2 * 1024 * 1024 * 1024;
var MAX_PERMANENT_FILES_TOTAL = 5e3;
var MAX_PERMANENT_BYTES_TOTAL = 8 * 1024 * 1024 * 1024;
var DAY_MS2 = 24 * 60 * 60 * 1e3;
var RATE_WINDOW_MS = 60 * 1e3;
var RATE_MAX_FAILURES = 30;
var MAX_NOTE_LENGTH = 120;
var BUSINESS_ERROR_CODES = /* @__PURE__ */ new Set([
  "LAN_DOWNLOAD_DISABLED",
  "GROUP_LAN_DOWNLOAD_DISABLED",
  "LAN_SERVER_UNAVAILABLE",
  "LAN_PORT_IN_USE",
  "LAN_PORT_FORBIDDEN",
  "LAN_FILE_NOT_FOUND",
  "LAN_STORAGE_ERROR",
  "LAN_QUOTA_EXCEEDED",
  "STORAGE_UNSUPPORTED",
  "MEDIA_UNAVAILABLE",
  "HANDOFF_UNAVAILABLE",
  "MEDIA_TOO_LARGE",
  "INVALID_MEDIA",
  "PERMISSION_DENIED"
]);
var VIRTUAL_IFACE_RE = /vethernet|wsl|docker|hyper-v|vmware|virtualbox|vbox|loopback|tailscale|zerotier|utun|npcap|bridge|virbr|br-|veth/i;
var SAFE_MIME_BY_EXT = {
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
  ".csv": "text/csv; charset=utf-8",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif"
};
function safeDownloadMime(fileName) {
  const ext = import_node_path2.default.extname(String(fileName || "")).toLowerCase();
  return SAFE_MIME_BY_EXT[ext] || "application/octet-stream";
}
function defaultLanStorageDir() {
  const override = typeof process.env.QQ_COMPANION_LAN_DIR === "string" ? process.env.QQ_COMPANION_LAN_DIR.trim() : "";
  if (override) return import_node_path2.default.resolve(override);
  if (process.platform === "win32" && typeof process.env.LOCALAPPDATA === "string" && process.env.LOCALAPPDATA.trim()) {
    return import_node_path2.default.join(process.env.LOCALAPPDATA.trim(), "qq-companion-bot", "lan-downloads");
  }
  return import_node_path2.default.join(import_node_os.default.homedir(), ".qq-companion-bot", "lan-downloads");
}
function scopeKeyOf(botId, groupOpenid) {
  return `${botId}:${groupOpenid}`;
}
function scopeHashOf(botId, groupOpenid) {
  return (0, import_node_crypto3.createHash)("sha256").update(JSON.stringify([botId, groupOpenid])).digest("hex").slice(0, 32);
}
function formatPickupCode(code) {
  const clean2 = normalizePickupCode(code);
  return clean2.length === 8 ? `${clean2.slice(0, 4)}-${clean2.slice(4)}` : clean2;
}
function normalizePickupCode(raw) {
  return String(raw || "").replace(/[\s-]+/g, "").toUpperCase();
}
function isPrivateRfc1918(ip) {
  return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}
function detectLanAddresses(getInterfaces = () => import_node_os.default.networkInterfaces()) {
  let raw;
  try {
    raw = getInterfaces() || {};
  } catch {
    raw = {};
  }
  const candidates = [];
  for (const [name, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || item.internal) continue;
      const family = typeof item.family === "number" ? item.family === 4 ? "IPv4" : "" : item.family;
      if (family !== "IPv4") continue;
      if (typeof item.address !== "string" || !item.address || item.address.startsWith("127.") || item.address.startsWith("169.254.")) continue;
      candidates.push({
        name,
        address: item.address,
        virtual: VIRTUAL_IFACE_RE.test(name),
        private: isPrivateRfc1918(item.address)
      });
    }
  }
  candidates.sort((a, b) => {
    if (a.virtual !== b.virtual) return a.virtual ? 1 : -1;
    if (a.private !== b.private) return a.private ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return {
    preferredIp: candidates[0]?.address || "127.0.0.1",
    lanIpUnavailable: candidates.length === 0,
    candidates: candidates.map(({ name, address, virtual }) => ({ name, address, virtual }))
  };
}
function escapeHtml2(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function formatBytes2(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
function formatTime(ms) {
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatRemaining2(expiresAt, now) {
  if (expiresAt === null || expiresAt === void 0) return "\u6C38\u4E45\u6709\u6548";
  const left = expiresAt - now;
  if (left <= 0) return "\u5373\u5C06\u8FC7\u671F";
  const hours = Math.ceil(left / (60 * 60 * 1e3));
  if (hours < 24) return `\u5269\u4F59 ${hours} \u5C0F\u65F6`;
  return `\u5269\u4F59 ${Math.ceil(left / DAY_MS2)} \u5929`;
}
function fileBadge(fileName) {
  const ext = import_node_path2.default.extname(String(fileName || "")).toLowerCase().replace(/^\./, "");
  if (["xlsx", "xls", "xlsm", "csv", "tsv"].includes(ext)) return { tag: ext.toUpperCase(), cls: "badge-excel" };
  if (["html", "htm"].includes(ext)) return { tag: "HTML", cls: "badge-html" };
  if (["md", "markdown"].includes(ext)) return { tag: "MD", cls: "badge-md" };
  if (ext === "pdf") return { tag: "PDF", cls: "badge-pdf" };
  if (["zip", "gz", "7z", "rar"].includes(ext)) return { tag: ext.toUpperCase(), cls: "badge-zip" };
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "ico"].includes(ext)) return { tag: ext.toUpperCase(), cls: "badge-img" };
  return { tag: (ext || "FILE").slice(0, 5).toUpperCase(), cls: "badge-other" };
}
function contentDisposition(fileName, mode = "attachment") {
  const clean2 = sanitizeFileName2(fileName);
  const ext = import_node_path2.default.extname(clean2).replace(/[^A-Za-z0-9.]/g, "").slice(0, 16);
  const stem = clean2.slice(0, clean2.length - import_node_path2.default.extname(clean2).length).replace(/[^A-Za-z0-9._-]/g, "_").replace(/_+/g, "_").slice(0, 60) || "download";
  const fallback = `${stem}${ext}`;
  const encoded = encodeURIComponent(clean2).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  const disposition = mode === "inline" ? "inline" : "attachment";
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
function safeNote(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_LENGTH);
}
function formatHostForUrl(host) {
  if (host.includes(":") && !host.startsWith("[")) return `[${host}]`;
  return host;
}
function safeTokenEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8"), bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return (0, import_node_crypto3.timingSafeEqual)(bufA, bufB);
}
var COMMON_CSS = `
*{box-sizing:border-box}
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#ffffff;--text:#1b1f23;--muted:#5c6570;--border:#e1e5ea;--accent:#1677ff;--accent-hover:#0958d9;--excel-bg:#e6f4ea;--excel-fg:#137333;--html-bg:#fff0e6;--html-fg:#c2410c;--md-bg:#e8f0fe;--md-fg:#1967d2;--pdf-bg:#fce8e6;--pdf-fg:#c5221f;--other-bg:#eef2f6;--other-fg:#3c4043;--code-bg:#f0f4f8;--shadow:0 2px 10px rgba(0,0,0,.04)}
@media(prefers-color-scheme:dark){:root{--bg:#121417;--card:#1c2026;--text:#e6edf3;--muted:#8b949e;--border:#30363d;--accent:#4493f8;--accent-hover:#6cb6ff;--excel-bg:#163522;--excel-fg:#7ee787;--html-bg:#3b1f12;--html-fg:#ffb085;--md-bg:#182b49;--md-fg:#79c0ff;--pdf-bg:#3c191a;--pdf-fg:#ffa198;--other-bg:#262c36;--other-fg:#c9d1d9;--code-bg:#22272e;--shadow:none}}
body{margin:0;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--text);line-height:1.55}
main{max-width:860px;margin:0 auto}
.card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:20px;box-shadow:var(--shadow)}
h1{margin:0 0 6px;font-size:22px}
.muted{color:var(--muted);font-size:13px;margin:0}
.header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.toolbar{display:flex;gap:10px;align-items:center;margin:14px 0 18px;flex-wrap:wrap}
input[type=text],input[type=search]{flex:1 1 220px;min-width:0;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg);color:var(--text);font:inherit}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 15px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text);font:inherit;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn-primary{background:var(--accent);border-color:var(--accent);color:#fff}
.btn-primary:hover{background:var(--accent-hover)}
.file-list{display:grid;gap:10px}
.file-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 16px;border:1px solid var(--border);border-radius:12px;background:var(--card);flex-wrap:wrap}
.file-main{display:flex;align-items:flex-start;gap:12px;min-width:0;flex:1 1 280px}
.badge{flex:none;font-size:11px;font-weight:700;padding:4px 8px;border-radius:7px;letter-spacing:.3px;margin-top:2px}
.badge-excel{background:var(--excel-bg);color:var(--excel-fg)}
.badge-html{background:var(--html-bg);color:var(--html-fg)}
.badge-md{background:var(--md-bg);color:var(--md-fg)}
.badge-pdf{background:var(--pdf-bg);color:var(--pdf-fg)}
.badge-zip,.badge-img,.badge-other{background:var(--other-bg);color:var(--other-fg)}
.file-actions{display:flex;align-items:center;gap:8px;flex:none}
.file-info{min-width:0;flex:1}
.file-name{font-weight:650;font-size:15px;word-break:break-all}
.file-meta{font-size:12px;color:var(--muted);margin-top:3px;display:flex;flex-wrap:wrap;gap:6px 12px}
.file-note{font-size:13px;margin-top:4px;color:var(--text);word-break:break-word}
.code-pill{display:inline-block;padding:1px 7px;border-radius:6px;background:var(--code-bg);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;font-weight:600;letter-spacing:.5px}
.empty{text-align:center;padding:38px 16px;color:var(--muted)}
footer{margin-top:18px;font-size:12px;color:var(--muted);text-align:center}
.center-card{max-width:460px;margin:48px auto;text-align:center}
.pickup-form{display:flex;gap:10px;margin-top:18px}
.pickup-input{text-align:center;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:18px;letter-spacing:2px;text-transform:uppercase}
@media(max-width:520px){.pickup-form{flex-direction:column}.file-row{flex-direction:column;align-items:stretch}.file-actions{width:100%}.file-actions .btn{flex:1}}
`;
function renderHomePage() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QQ \u7FA4\u5185\u7F51\u6587\u4EF6\u670D\u52A1</title><style>${COMMON_CSS}</style></head>
<body><main><section class="card center-card">
<h1>\u5185\u7F51\u6587\u4EF6\u9884\u89C8\u4E0E\u4E0B\u8F7D</h1>
<p class="muted">\u8BF7\u8F93\u5165\u673A\u5668\u4EBA\u56DE\u590D\u7684 8 \u4F4D\u63D0\u53D6\u7801\u6253\u5F00\u6216\u4E0B\u8F7D\u5355\u4E2A\u6587\u4EF6\uFF08HTML\u3001Excel\u3001Markdown\u3001PDF\u3001\u56FE\u7247\u7B49\u652F\u6301\u6D4F\u89C8\u5668\u76F4\u63A5\u5C55\u793A\uFF09\uFF1B\u5982\u9700\u67E5\u770B\u672C\u7FA4\u6587\u4EF6\u5217\u8868\uFF0C\u8BF7\u6253\u5F00\u7BA1\u7406\u5458\u63D0\u4F9B\u7684\u672C\u7FA4\u4E13\u5C5E\u9875\u9762\u3002</p>
<form id="pickup-form" class="pickup-form" method="GET" action="/c/">
<input id="pickup-code" class="pickup-input" type="text" placeholder="\u4F8B\u5982 K7M9-P2X4" maxlength="16" autocomplete="off" spellcheck="false" required aria-label="\u63D0\u53D6\u7801">
<button type="submit" class="btn btn-primary">\u6253\u5F00 / \u4E0B\u8F7D</button>
</form>
<p id="pickup-error" class="muted" style="margin-top:12px;color:#d93025" hidden></p>
<footer>\u5404 QQ \u7FA4\u6587\u4EF6\u5F7C\u6B64\u4E25\u683C\u9694\u79BB\uFF0C\u9996\u9875\u4E0D\u5217\u51FA\u4EFB\u4F55\u7FA4\u6216\u6587\u4EF6\u4FE1\u606F\u3002</footer>
</section></main>
<script>
document.getElementById('pickup-form').addEventListener('submit',function(e){
  e.preventDefault();
  var raw=(document.getElementById('pickup-code').value||'').replace(/[\\s-]+/g,'').toUpperCase();
  var err=document.getElementById('pickup-error');
  if(!/^[A-Z0-9]{8}$/.test(raw)){err.textContent='\u8BF7\u8F93\u5165\u6709\u6548\u7684 8 \u4F4D\u5B57\u6BCD\u6570\u5B57\u63D0\u53D6\u7801\u3002';err.hidden=false;return;}
  err.hidden=true;
  window.location.href='/c/'+encodeURIComponent(raw);
});
</script></body></html>`;
}
function renderNotFoundPage(title, detail) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml2(title)}</title><style>${COMMON_CSS}</style></head>
<body><main><section class="card center-card">
<h1>${escapeHtml2(title)}</h1>
<p class="muted" style="margin-top:8px">${escapeHtml2(detail)}</p>
<div style="margin-top:18px"><a class="btn" href="/">\u8FD4\u56DE\u63D0\u53D6\u7801\u9996\u9875</a></div>
</section></main></body></html>`;
}
function renderGroupPortalPage({ groupTitle, token, files, now }) {
  const rowsHtml = files.length ? files.map((f) => {
    const badge = fileBadge(f.fileName);
    const viewUrl = `/g/${encodeURIComponent(token)}/f/${encodeURIComponent(f.id)}/${encodeURIComponent(f.fileName)}`;
    const dlUrl = `${viewUrl}?download=1`;
    const previewable = isPreviewableFile(f.fileName);
    const searchText = escapeHtml2(`${f.fileName} ${f.note || ""} ${formatPickupCode(f.pickupCode)}`.toLowerCase());
    const actionsHtml = previewable ? `<div class="file-actions"><a class="btn btn-primary" href="${viewUrl}" target="_blank" rel="noopener">\u67E5\u770B</a><a class="btn" href="${dlUrl}" download="${escapeHtml2(f.fileName)}">\u4E0B\u8F7D</a></div>` : `<div class="file-actions"><a class="btn btn-primary" href="${dlUrl}" download="${escapeHtml2(f.fileName)}">\u4E0B\u8F7D</a></div>`;
    return `<article class="file-row" data-search="${searchText}">
<div class="file-main">
<span class="badge ${badge.cls}">${escapeHtml2(badge.tag)}</span>
<div class="file-info">
<div class="file-name">${escapeHtml2(f.fileName)}</div>
${f.note ? `<div class="file-note">${escapeHtml2(f.note)}</div>` : ""}
<div class="file-meta">
<span>${escapeHtml2(formatBytes2(f.bytes))}</span>
<span>\u63D0\u53D6\u7801 <span class="code-pill">${escapeHtml2(formatPickupCode(f.pickupCode))}</span></span>
<span>\u53D1\u5E03\u4E8E ${escapeHtml2(formatTime(f.createdAt))}</span>
<span>${escapeHtml2(formatRemaining2(f.expiresAt, now))}</span>
</div>
</div>
</div>
${actionsHtml}
</article>`;
  }).join("\n") : `<div class="empty">\u672C\u7FA4\u6682\u65E0\u53EF\u8BBF\u95EE\u7684\u5185\u7F51\u6587\u4EF6\u3002<br>\u5F53\u673A\u5668\u4EBA\u5728\u7FA4\u5185\u751F\u6210 HTML\u3001Excel \u6216\u6587\u6863\u540E\uFF0C\u5237\u65B0\u672C\u9875\u5373\u53EF\u5728\u7EBF\u67E5\u770B\u6216\u4E0B\u8F7D\u3002</div>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml2(groupTitle)} \xB7 \u5185\u7F51\u6587\u4EF6\u5217\u8868</title><style>${COMMON_CSS}</style></head>
<body><main><section class="card">
<div class="header">
<div>
<h1>${escapeHtml2(groupTitle)} \xB7 \u5185\u7F51\u6587\u4EF6\u5217\u8868</h1>
<p class="muted">\u5F53\u524D\u5171 ${files.length} \u4E2A\u6709\u6548\u6587\u4EF6 \xB7 \u4EC5\u5C55\u793A\u672C\u7FA4\u6587\u4EF6\uFF0C\u4E0E\u5176\u4ED6\u7FA4\u5B8C\u5168\u9694\u79BB</p>
</div>
<button type="button" class="btn" onclick="location.reload()">\u5237\u65B0\u5217\u8868</button>
</div>
<div class="toolbar">
<input id="filter" type="search" placeholder="\u6309\u6587\u4EF6\u540D\u3001\u5907\u6CE8\u6216\u63D0\u53D6\u7801\u7B5B\u9009..." aria-label="\u7B5B\u9009\u6587\u4EF6">
</div>
<div id="list" class="file-list">${rowsHtml}</div>
<footer>\u672C\u9875\u9762\u4EC5\u9650\u5F53\u524D QQ \u7FA4\u6210\u5458\u5728\u516C\u53F8\u5185\u7F51\u4F7F\u7528\uFF0C\u8BF7\u52FF\u5916\u4F20\u7FA4\u4E13\u5C5E\u94FE\u63A5\u3002\u9650\u65F6\u6587\u4EF6\u5230\u671F\u540E\u5C06\u81EA\u52A8\u6E05\u7406\uFF0C\u6C38\u4E45\u6587\u4EF6\u5728\u672C\u5730\u6587\u4EF6\u672A\u5220\u9664\u524D\u6301\u7EED\u6709\u6548\u3002</footer>
</section></main>
<script>
var input=document.getElementById('filter');
if(input){input.addEventListener('input',function(){
  var q=(input.value||'').trim().toLowerCase();
  document.querySelectorAll('.file-row').forEach(function(row){
    var text=row.getAttribute('data-search')||'';
    row.style.display=!q||text.indexOf(q)>=0?'':'none';
  });
});}
</script></body></html>`;
}
var LanFileServer = class {
  constructor(options = {}) {
    this.storageDir = options.storageDir ? import_node_path2.default.resolve(options.storageDir) : defaultLanStorageDir();
    this.now = typeof options.now === "function" ? options.now : () => Date.now();
    this.getInterfaces = typeof options.networkInterfaces === "function" ? options.networkInterfaces : () => import_node_os.default.networkInterfaces();
    this.allowEphemeralPort = options.allowEphemeralPort === true;
    const q = options.quotas && typeof options.quotas === "object" ? options.quotas : {};
    this.maxTimedFilesPerGroup = Number.isInteger(q.maxTimedFilesPerGroup) && q.maxTimedFilesPerGroup > 0 ? q.maxTimedFilesPerGroup : MAX_FILES_PER_GROUP;
    this.maxTimedBytesPerGroup = Number.isInteger(q.maxTimedBytesPerGroup) && q.maxTimedBytesPerGroup > 0 ? q.maxTimedBytesPerGroup : MAX_BYTES_PER_GROUP;
    this.maxTimedFilesTotal = Number.isInteger(q.maxTimedFilesTotal) && q.maxTimedFilesTotal > 0 ? q.maxTimedFilesTotal : MAX_FILES_TOTAL;
    this.maxTimedBytesTotal = Number.isInteger(q.maxTimedBytesTotal) && q.maxTimedBytesTotal > 0 ? q.maxTimedBytesTotal : MAX_BYTES_TOTAL;
    this.maxPermanentFilesPerGroup = Number.isInteger(q.maxPermanentFilesPerGroup) && q.maxPermanentFilesPerGroup > 0 ? q.maxPermanentFilesPerGroup : MAX_PERMANENT_FILES_PER_GROUP;
    this.maxPermanentBytesPerGroup = Number.isInteger(q.maxPermanentBytesPerGroup) && q.maxPermanentBytesPerGroup > 0 ? q.maxPermanentBytesPerGroup : MAX_PERMANENT_BYTES_PER_GROUP;
    this.maxPermanentFilesTotal = Number.isInteger(q.maxPermanentFilesTotal) && q.maxPermanentFilesTotal > 0 ? q.maxPermanentFilesTotal : MAX_PERMANENT_FILES_TOTAL;
    this.maxPermanentBytesTotal = Number.isInteger(q.maxPermanentBytesTotal) && q.maxPermanentBytesTotal > 0 ? q.maxPermanentBytesTotal : MAX_PERMANENT_BYTES_TOTAL;
    this.config = { enabled: true, port: DEFAULT_LAN_PORT, publicHost: "", retentionDays: DEFAULT_LAN_RETENTION_DAYS };
    this.allowedGroups = /* @__PURE__ */ new Map();
    this.index = { schema: 1, groups: {}, files: [] };
    this.indexLoaded = false;
    this.orphanSweepBlocked = false;
    this.server = null;
    this.listeningPort = null;
    this.state = "disabled";
    this.errorCode = "";
    this.lifecycleChain = Promise.resolve();
    this.writeSeq = 0;
    this.saveTimer = null;
    this.failRates = /* @__PURE__ */ new Map();
    this.inFlightDiskKeys = /* @__PURE__ */ new Set();
    this.inFlightPickupCodes = /* @__PURE__ */ new Set();
  }
  _hasExistingDownloadFiles() {
    const groupsRoot = import_node_path2.default.join(this.storageDir, "groups");
    try {
      for (const dirEntry of import_node_fs.default.readdirSync(groupsRoot, { withFileTypes: true })) {
        if (!dirEntry.isDirectory() || !/^[a-f0-9]{32}$/.test(dirEntry.name)) continue;
        const entries = import_node_fs.default.readdirSync(import_node_path2.default.join(groupsRoot, dirEntry.name));
        if (entries.some((name) => name.endsWith(".bin"))) return true;
      }
      return false;
    } catch {
      return true;
    }
  }
  ensureLoaded() {
    if (this.indexLoaded) return;
    const groupsRoot = import_node_path2.default.join(this.storageDir, "groups");
    try {
      import_node_fs.default.mkdirSync(groupsRoot, { recursive: true });
    } catch {
      throw fault2("LAN_STORAGE_ERROR", "\u5185\u7F51\u4E0B\u8F7D\u5B58\u50A8\u76EE\u5F55\u4E0D\u53EF\u8BBF\u95EE\uFF0C\u8BF7\u68C0\u67E5\u672C\u673A\u78C1\u76D8\u4E0E\u6743\u9650\u3002");
    }
    const indexPath = import_node_path2.default.join(this.storageDir, "index.json");
    let raw;
    try {
      raw = import_node_fs.default.readFileSync(indexPath, "utf8");
    } catch (err) {
      if (err?.code === "ENOENT") {
        this.orphanSweepBlocked = this._hasExistingDownloadFiles();
        this.index = { schema: 1, groups: {}, files: [], ...this.orphanSweepBlocked ? { orphanSweepBlocked: true } : {} };
        this.indexLoaded = true;
        return;
      }
      throw fault2("LAN_STORAGE_ERROR", "\u5185\u7F51\u4E0B\u8F7D\u7D22\u5F15\u8BFB\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u672C\u673A\u78C1\u76D8\u4E0E\u6743\u9650\u3002");
    }
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.schema !== 1 || typeof parsed.groups !== "object" || !parsed.groups || !Array.isArray(parsed.files)) {
        throw new Error("Invalid index schema");
      }
      const groups = {};
      for (const [k, g] of Object.entries(parsed.groups)) {
        if (!g || !BOT_IDS.includes(g.botId) || typeof g.groupOpenid !== "string" || !GROUP_ID_RE2.test(g.groupOpenid) || typeof g.token !== "string" || !GROUP_TOKEN_RE.test(g.token)) continue;
        const expectedKey = scopeKeyOf(g.botId, g.groupOpenid);
        if (k !== expectedKey) continue;
        groups[expectedKey] = {
          botId: g.botId,
          groupOpenid: g.groupOpenid,
          scopeHash: scopeHashOf(g.botId, g.groupOpenid),
          token: g.token,
          label: typeof g.label === "string" ? g.label.slice(0, 60) : "",
          createdAt: Number.isSafeInteger(g.createdAt) ? g.createdAt : this.now(),
          rotatedAt: Number.isSafeInteger(g.rotatedAt) ? g.rotatedAt : this.now()
        };
      }
      const files = [];
      const seenIds = /* @__PURE__ */ new Set();
      let skippedFiles = 0;
      for (const f of parsed.files) {
        if (!f || typeof f.id !== "string" || !FILE_ID_RE.test(f.id) || seenIds.has(f.id) || !BOT_IDS.includes(f.botId) || typeof f.groupOpenid !== "string" || !GROUP_ID_RE2.test(f.groupOpenid) || typeof f.pickupCode !== "string" || !PICKUP_RE.test(f.pickupCode) || typeof f.fileName !== "string" || !f.fileName || !Number.isSafeInteger(f.bytes) || f.bytes < 1 || f.bytes > MAX_FILE_BYTES || !Number.isSafeInteger(f.createdAt) || f.expiresAt !== null && !Number.isSafeInteger(f.expiresAt)) {
          skippedFiles++;
          continue;
        }
        seenIds.add(f.id);
        files.push({
          id: f.id,
          pickupCode: f.pickupCode,
          botId: f.botId,
          groupOpenid: f.groupOpenid,
          scopeHash: scopeHashOf(f.botId, f.groupOpenid),
          fileName: sanitizeFileName2(f.fileName),
          mimeType: typeof f.mimeType === "string" ? f.mimeType.slice(0, 255) : "",
          bytes: f.bytes,
          sha256: typeof f.sha256 === "string" && /^[a-f0-9]{64}$/.test(f.sha256) ? f.sha256 : "",
          note: safeNote(f.note),
          requestId: typeof f.requestId === "string" ? f.requestId.slice(0, 160) : "",
          uploadedBy: typeof f.uploadedBy === "string" ? f.uploadedBy.slice(0, 160) : "",
          createdAt: f.createdAt,
          expiresAt: f.expiresAt,
          downloadCount: Number.isSafeInteger(f.downloadCount) && f.downloadCount >= 0 ? f.downloadCount : 0
        });
      }
      const blocked = parsed.orphanSweepBlocked === true || skippedFiles > 0;
      this.orphanSweepBlocked = blocked;
      this.index = { schema: 1, groups, files, ...blocked ? { orphanSweepBlocked: true } : {} };
      this.indexLoaded = true;
    } catch {
      try {
        const backup = import_node_path2.default.join(this.storageDir, `index.corrupt.${Date.now()}.json`);
        import_node_fs.default.renameSync(indexPath, backup);
      } catch {
      }
      this.orphanSweepBlocked = true;
      this.index = { schema: 1, groups: {}, files: [], orphanSweepBlocked: true };
      this.indexLoaded = true;
    }
  }
  saveIndex() {
    this.ensureLoaded();
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    import_node_fs.default.mkdirSync(import_node_path2.default.join(this.storageDir, "groups"), { recursive: true });
    const indexPath = import_node_path2.default.join(this.storageDir, "index.json");
    const tmpPath = import_node_path2.default.join(this.storageDir, `index.${process.pid}.${++this.writeSeq}.tmp`);
    if (this.orphanSweepBlocked) this.index.orphanSweepBlocked = true;
    else delete this.index.orphanSweepBlocked;
    const payload = JSON.stringify(this.index);
    try {
      import_node_fs.default.writeFileSync(tmpPath, payload, "utf8");
      try {
        import_node_fs.default.renameSync(tmpPath, indexPath);
      } catch {
        import_node_fs.default.copyFileSync(tmpPath, indexPath);
        try {
          import_node_fs.default.unlinkSync(tmpPath);
        } catch {
        }
      }
    } catch {
      try {
        import_node_fs.default.unlinkSync(tmpPath);
      } catch {
      }
      throw fault2("LAN_STORAGE_ERROR", "\u5185\u7F51\u4E0B\u8F7D\u7D22\u5F15\u4FDD\u5B58\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u672C\u673A\u78C1\u76D8\u7A7A\u95F4\u4E0E\u6743\u9650\u3002");
    }
  }
  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        this.saveIndex();
      } catch {
      }
    }, 500);
    this.saveTimer.unref?.();
  }
  ensureGroupRecord(botId, groupOpenid, label = "") {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE2.test(groupOpenid)) {
      throw fault2("INVALID_MEDIA", "\u76EE\u6807\u673A\u5668\u4EBA\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    }
    const key = scopeKeyOf(botId, groupOpenid);
    let record = this.index.groups[key];
    let dirty = false;
    if (!record) {
      const now = this.now();
      record = {
        botId,
        groupOpenid,
        scopeHash: scopeHashOf(botId, groupOpenid),
        token: (0, import_node_crypto3.randomBytes)(24).toString("base64url"),
        label: typeof label === "string" ? label.slice(0, 60) : "",
        createdAt: now,
        rotatedAt: now
      };
      this.index.groups[key] = record;
      dirty = true;
    } else if (typeof label === "string" && label !== record.label) {
      record.label = label.slice(0, 60);
      dirty = true;
    }
    if (dirty) this.saveIndex();
    return record;
  }
  fileDiskPath(scopeHash, fileId) {
    if (!/^[a-f0-9]{32}$/.test(scopeHash) || !FILE_ID_RE.test(fileId)) {
      throw fault2("LAN_FILE_NOT_FOUND", "\u6587\u4EF6\u6807\u8BC6\u65E0\u6548\u3002");
    }
    const groupDir = import_node_path2.default.resolve(this.storageDir, "groups", scopeHash);
    const resolved = import_node_path2.default.resolve(groupDir, `${fileId}.bin`);
    if (import_node_path2.default.dirname(resolved) !== groupDir) throw fault2("LAN_FILE_NOT_FOUND", "\u6587\u4EF6\u8DEF\u5F84\u65E0\u6548\u3002");
    return resolved;
  }
  _statDiskFile(scopeHash, fileId) {
    let target;
    try {
      target = this.fileDiskPath(scopeHash, fileId);
    } catch {
      return { state: "missing" };
    }
    try {
      const stat = import_node_fs.default.lstatSync(target);
      return stat.isFile() && !stat.isSymbolicLink() ? { state: "present" } : { state: "missing" };
    } catch (err) {
      if (err?.code === "ENOENT" || err?.code === "ENOTDIR") return { state: "missing" };
      return { state: "error", code: err?.code || "UNKNOWN" };
    }
  }
  _isActive(file, now) {
    return file.expiresAt === null || file.expiresAt > now;
  }
  unlinkFileSafe(scopeHash, fileId) {
    try {
      const target = this.fileDiskPath(scopeHash, fileId);
      if (import_node_fs.default.existsSync(target)) import_node_fs.default.unlinkSync(target);
    } catch {
    }
  }
  isGroupAccessible(botId, groupOpenid) {
    if (!this.config.enabled || this.state !== "running") return false;
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    return !!policy && policy.allowed === true;
  }
  baseUrlInfo() {
    const detected = detectLanAddresses(this.getInterfaces);
    const host = this.config.publicHost || detected.preferredIp;
    const port = this.listeningPort ?? this.config.port;
    const baseUrl = `http://${formatHostForUrl(host)}:${port}`;
    const displayHost = `${formatHostForUrl(host)}:${port}`;
    return { ...detected, host, port, baseUrl, displayHost };
  }
  portalUrlFor(token) {
    return `${this.baseUrlInfo().baseUrl}/g/${encodeURIComponent(token)}/`;
  }
  downloadUrlFor(token, file) {
    return `${this.baseUrlInfo().baseUrl}/g/${encodeURIComponent(token)}/f/${encodeURIComponent(file.id)}/${encodeURIComponent(file.fileName)}`;
  }
  configure(params = {}) {
    const run = this.lifecycleChain.then(() => this._applyConfig(params));
    this.lifecycleChain = run.catch(() => {
    });
    return run;
  }
  async _applyConfig(params = {}) {
    const enabled = params.enabled !== false;
    const port = Number.isInteger(params.port) && (params.port >= 1024 && params.port <= 65535 || this.allowEphemeralPort && params.port === 0) ? params.port : DEFAULT_LAN_PORT;
    const publicHost = typeof params.publicHost === "string" ? params.publicHost.trim().slice(0, 253) : "";
    const retentionDays = Number.isInteger(params.retentionDays) && params.retentionDays >= 0 && params.retentionDays <= 30 ? params.retentionDays : DEFAULT_LAN_RETENTION_DAYS;
    this.config = { enabled, port, publicHost, retentionDays };
    try {
      this.ensureLoaded();
    } catch (err) {
      await this._stopServer();
      this.state = enabled ? "error" : "disabled";
      this.errorCode = enabled ? BUSINESS_ERROR_CODES.has(err?.code) ? err.code : "LAN_STORAGE_ERROR" : "";
      return this.statusSnapshot();
    }
    const nextGroups = /* @__PURE__ */ new Map();
    let indexDirty = false;
    for (const g of Array.isArray(params.groups) ? params.groups : []) {
      if (!g || !BOT_IDS.includes(g.botId) || typeof g.groupOpenid !== "string" || !GROUP_ID_RE2.test(g.groupOpenid)) continue;
      const key = scopeKeyOf(g.botId, g.groupOpenid);
      const label = typeof g.label === "string" ? g.label.slice(0, 60) : "";
      nextGroups.set(key, { botId: g.botId, groupOpenid: g.groupOpenid, label, allowed: g.allowed !== false });
      const existing = this.index.groups[key];
      if (!existing) {
        const now = this.now();
        this.index.groups[key] = {
          botId: g.botId,
          groupOpenid: g.groupOpenid,
          scopeHash: scopeHashOf(g.botId, g.groupOpenid),
          token: (0, import_node_crypto3.randomBytes)(24).toString("base64url"),
          label,
          createdAt: now,
          rotatedAt: now
        };
        indexDirty = true;
      } else if (existing.label !== label) {
        existing.label = label;
        indexDirty = true;
      }
    }
    this.allowedGroups = nextGroups;
    const portChanged = this.listeningPort !== port && !(this.allowEphemeralPort && port === 0 && this.server);
    this.config = { enabled, port, publicHost, retentionDays };
    if (indexDirty) this.saveIndex();
    this.pruneExpired();
    if (!enabled) {
      await this._stopServer();
      this.state = "disabled";
      this.errorCode = "";
      return this.statusSnapshot();
    }
    if (this.server && this.state === "running" && !portChanged) {
      return this.statusSnapshot();
    }
    await this._stopServer();
    await this._startServer(port);
    return this.statusSnapshot();
  }
  async _startServer(port) {
    const server = import_node_http.default.createServer((req, res) => {
      try {
        this._handleHttp(req, res);
      } catch {
        try {
          if (!res.headersSent) {
            this._setSecurityHeaders(res, false);
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          }
          if (!res.writableEnded) res.end("Internal Server Error");
        } catch {
        }
      }
    });
    server.requestTimeout = 3e4;
    server.headersTimeout = 15e3;
    try {
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          server.off("listening", onListening);
          reject(err);
        };
        const onListening = () => {
          server.off("error", onError);
          resolve();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, "0.0.0.0");
      });
      server.on("error", () => {
      });
      const addr = server.address();
      this.server = server;
      this.listeningPort = typeof addr === "object" && addr ? addr.port : port;
      this.state = "running";
      this.errorCode = "";
    } catch (err) {
      try {
        server.close();
      } catch {
      }
      this.server = null;
      this.listeningPort = null;
      this.state = "error";
      this.errorCode = err?.code === "EADDRINUSE" ? "LAN_PORT_IN_USE" : err?.code === "EACCES" ? "LAN_PORT_FORBIDDEN" : "LAN_SERVER_UNAVAILABLE";
    }
  }
  async _stopServer() {
    const old = this.server;
    this.server = null;
    this.listeningPort = null;
    if (!old) return;
    await new Promise((resolve) => {
      try {
        old.closeAllConnections?.();
      } catch {
      }
      old.close(() => resolve());
    });
  }
  async close() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      try {
        this.saveIndex();
      } catch {
      }
    }
    const run = this.lifecycleChain.then(() => this._stopServer());
    this.lifecycleChain = run.catch(() => {
    });
    await run;
    this.state = "disabled";
  }
  _clientIp(req) {
    return req.socket?.remoteAddress || "unknown";
  }
  _isRateLimited(ip) {
    const now = this.now();
    const list = (this.failRates.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (list.length) this.failRates.set(ip, list);
    else this.failRates.delete(ip);
    return list.length >= RATE_MAX_FAILURES;
  }
  _recordFailure(ip) {
    const now = this.now();
    const list = (this.failRates.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    list.push(now);
    this.failRates.set(ip, list);
    if (this.failRates.size > 512) this.failRates.delete(this.failRates.keys().next().value);
  }
  _findGroupByToken(token) {
    if (typeof token !== "string" || !GROUP_TOKEN_RE.test(token)) return null;
    let matched = null;
    for (const g of Object.values(this.index.groups)) {
      if (safeTokenEqual(g.token, token)) matched = g;
    }
    return matched;
  }
  _setSecurityHeaders(res, isHtml = false) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    if (isHtml) {
      res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    }
  }
  _sendHtml(res, status, html, headOnly = false) {
    const body = Buffer.from(html, "utf8");
    this._setSecurityHeaders(res, true);
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Content-Length": body.length });
    res.end(headOnly ? void 0 : body);
  }
  _sendJson(res, status, data, headOnly = false) {
    const body = Buffer.from(JSON.stringify(data), "utf8");
    this._setSecurityHeaders(res, false);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": body.length });
    res.end(headOnly ? void 0 : body);
  }
  _serveFile(req, res, file, { headOnly = false, forceDownload = false, canonicalPath = "" } = {}) {
    let diskPath;
    try {
      diskPath = this.fileDiskPath(file.scopeHash, file.id);
    } catch {
      this._sendHtml(res, 404, renderNotFoundPage("\u6587\u4EF6\u4E0D\u53EF\u7528", "\u672A\u627E\u5230\u8BE5\u6587\u4EF6\uFF0C\u53EF\u80FD\u5DF2\u8FC7\u671F\u6216\u5DF2\u88AB\u6E05\u7406\u3002"), headOnly);
      return;
    }
    let stat;
    try {
      stat = import_node_fs.default.lstatSync(diskPath);
    } catch (err) {
      if (err?.code === "ENOENT" || err?.code === "ENOTDIR") {
        const idx = this.index.files.findIndex((f) => f.id === file.id);
        if (idx >= 0) {
          this.index.files.splice(idx, 1);
          this.scheduleSave();
        }
      }
      this._sendHtml(res, 404, renderNotFoundPage("\u6587\u4EF6\u4E0D\u53EF\u7528", "\u6587\u4EF6\u5DF2\u4E0D\u5B58\u5728\u6216\u5DF2\u88AB\u6E05\u7406\u3002"), headOnly);
      return;
    }
    if (!stat.isFile() || stat.isSymbolicLink()) {
      const idx = this.index.files.findIndex((f) => f.id === file.id);
      if (idx >= 0) {
        this.index.files.splice(idx, 1);
        this.scheduleSave();
      }
      this._sendHtml(res, 404, renderNotFoundPage("\u6587\u4EF6\u4E0D\u53EF\u7528", "\u6587\u4EF6\u5DF2\u4E0D\u53EF\u8BFB\u53D6\u3002"), headOnly);
      return;
    }
    const mode = forceDownload ? "download" : classifyPreviewMode(file.fileName);
    const downloadHref = `${canonicalPath}?download=1`;
    if (mode === "excel") {
      const ext = import_node_path2.default.extname(file.fileName).toLowerCase();
      const maxBytes = ext === ".csv" || ext === ".tsv" ? MAX_CSV_PREVIEW_BYTES : MAX_EXCEL_PREVIEW_BYTES;
      let parsed = null;
      let errorReason = "";
      if (stat.size > maxBytes) {
        const mb = Math.round(maxBytes / (1024 * 1024));
        errorReason = `\u8BE5\u8868\u683C\u6587\u4EF6\u8D85\u8FC7\u5728\u7EBF\u9884\u89C8\u4E0A\u9650\uFF08${mb} MB\uFF09\uFF0C\u8BF7\u70B9\u51FB\u300C\u4E0B\u8F7D\u539F\u6587\u4EF6\u300D\u4F7F\u7528\u672C\u5730\u8F6F\u4EF6\u6253\u5F00\u3002`;
      } else {
        try {
          const buf = import_node_fs.default.readFileSync(diskPath);
          const result = parseSpreadsheetFile(file.fileName, buf);
          parsed = result.parsed || null;
          errorReason = result.errorReason || "";
        } catch {
          errorReason = "\u8BFB\u53D6\u8868\u683C\u6587\u4EF6\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u76F4\u63A5\u4E0B\u8F7D\u539F\u6587\u4EF6\u3002";
        }
      }
      const html = renderSpreadsheetPreviewPage({
        fileName: file.fileName,
        bytes: stat.size,
        note: file.note || "",
        expiresAt: file.expiresAt,
        now: this.now(),
        downloadHref,
        parsed,
        errorReason
      });
      if (!headOnly) {
        file.downloadCount = (file.downloadCount || 0) + 1;
        this.scheduleSave();
      }
      this._sendHtml(res, 200, html, headOnly);
      return;
    }
    if (mode === "markdown") {
      let buf = null;
      if (stat.size <= MAX_MARKDOWN_PREVIEW_BYTES) {
        try {
          buf = import_node_fs.default.readFileSync(diskPath);
        } catch {
          this._sendHtml(res, 500, renderNotFoundPage("\u8BFB\u53D6\u5931\u8D25", "\u6587\u4EF6\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002"), headOnly);
          return;
        }
      }
      const html = renderMarkdownPreviewPage({
        fileName: file.fileName,
        bytes: stat.size,
        note: file.note || "",
        expiresAt: file.expiresAt,
        now: this.now(),
        downloadHref,
        buf
      });
      if (!headOnly) {
        file.downloadCount = (file.downloadCount || 0) + 1;
        this.scheduleSave();
      }
      this._sendHtml(res, 200, html, headOnly);
      return;
    }
    this._setSecurityHeaders(res, false);
    if (mode === "html") {
      let charset = "utf-8";
      try {
        const sampleLen = Math.min(stat.size, 65536);
        if (sampleLen > 0) {
          const fd = import_node_fs.default.openSync(diskPath, "r");
          try {
            const sample = Buffer.allocUnsafe(sampleLen);
            const n = import_node_fs.default.readSync(fd, sample, 0, sampleLen, 0);
            charset = detectHtmlCharsetFromSample(sample.subarray(0, n), stat.size > n);
          } finally {
            import_node_fs.default.closeSync(fd);
          }
        }
      } catch {
      }
      res.setHeader("Content-Security-Policy", "sandbox allow-scripts allow-forms allow-popups allow-downloads");
      res.writeHead(200, {
        "Content-Type": `text/html; charset=${charset}`,
        "Content-Length": stat.size,
        "Content-Disposition": contentDisposition(file.fileName, "inline")
      });
    } else if (mode === "svg") {
      res.setHeader("Content-Security-Policy", "sandbox");
      res.writeHead(200, {
        "Content-Type": "image/svg+xml",
        "Content-Length": stat.size,
        "Content-Disposition": contentDisposition(file.fileName, "inline")
      });
    } else if (mode === "inline") {
      res.writeHead(200, {
        "Content-Type": inlineMimeFor(file.fileName),
        "Content-Length": stat.size,
        "Content-Disposition": contentDisposition(file.fileName, "inline")
      });
    } else {
      res.writeHead(200, {
        "Content-Type": safeDownloadMime(file.fileName),
        "Content-Length": stat.size,
        "Content-Disposition": contentDisposition(file.fileName, "attachment")
      });
    }
    if (headOnly) {
      res.end();
      return;
    }
    file.downloadCount = (file.downloadCount || 0) + 1;
    this.scheduleSave();
    const stream = import_node_fs.default.createReadStream(diskPath);
    stream.on("error", () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  }
  _handleHttp(req, res) {
    const method = (req.method || "").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      this._setSecurityHeaders(res, false);
      res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
      res.end(method === "HEAD" ? void 0 : "Method Not Allowed");
      return;
    }
    const headOnly = method === "HEAD";
    let pathname, forceDownload = false;
    try {
      const url = new URL(req.url || "/", "http://localhost");
      pathname = url.pathname;
      const dlParam = url.searchParams.get("download");
      forceDownload = dlParam === "1" || dlParam === "true";
    } catch {
      this._sendHtml(res, 400, renderNotFoundPage("\u8BF7\u6C42\u65E0\u6548", "\u8BF7\u6C42\u8DEF\u5F84\u683C\u5F0F\u4E0D\u6B63\u786E\u3002"), headOnly);
      return;
    }
    if (pathname === "/health") {
      this._sendJson(res, 200, { ok: true }, headOnly);
      return;
    }
    if (pathname === "/favicon.ico") {
      this._setSecurityHeaders(res, false);
      res.writeHead(204);
      res.end();
      return;
    }
    if (pathname === "/" || pathname === "") {
      this._sendHtml(res, 200, renderHomePage(), headOnly);
      return;
    }
    const ip = this._clientIp(req);
    const wantsJson = String(req.headers.accept || "").includes("application/json");
    const respond404 = (title, detail) => {
      this._recordFailure(ip);
      if (wantsJson) this._sendJson(res, 404, { ok: false, error: "NOT_FOUND" }, headOnly);
      else this._sendHtml(res, 404, renderNotFoundPage(title, detail), headOnly);
    };
    if (this._isRateLimited(ip)) {
      if (wantsJson) this._sendJson(res, 429, { ok: false, error: "RATE_LIMITED" }, headOnly);
      else this._sendHtml(res, 429, renderNotFoundPage("\u8BF7\u6C42\u8FC7\u4E8E\u9891\u7E41", "\u77ED\u65F6\u95F4\u5185\u5931\u8D25\u6B21\u6570\u8FC7\u591A\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002"), headOnly);
      return;
    }
    try {
      this.ensureLoaded();
    } catch {
      if (wantsJson) this._sendJson(res, 503, { ok: false, error: "LAN_STORAGE_ERROR" }, headOnly);
      else this._sendHtml(res, 503, renderNotFoundPage("\u670D\u52A1\u6682\u4E0D\u53EF\u7528", "\u5185\u7F51\u4E0B\u8F7D\u7D22\u5F15\u6682\u4E0D\u53EF\u8BFB\u53D6\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002"), headOnly);
      return;
    }
    this.pruneExpired({ ignoreSaveError: true });
    const now = this.now();
    const pickupMatch = /^\/c\/([^/]+)\/?$/.exec(pathname);
    if (pickupMatch) {
      let decoded;
      try {
        decoded = decodeURIComponent(pickupMatch[1]);
      } catch {
        respond404("\u63D0\u53D6\u7801\u65E0\u6548", "\u63D0\u53D6\u7801\u683C\u5F0F\u4E0D\u6B63\u786E\u3002");
        return;
      }
      const code = normalizePickupCode(decoded);
      if (!PICKUP_RE.test(code)) {
        respond404("\u63D0\u53D6\u7801\u65E0\u6548", "\u8BF7\u68C0\u67E5 8 \u4F4D\u63D0\u53D6\u7801\u662F\u5426\u8F93\u5165\u5B8C\u6574\u3002");
        return;
      }
      const file = this.index.files.find((f) => f.pickupCode === code && this._isActive(f, now));
      if (!file || !this.isGroupAccessible(file.botId, file.groupOpenid)) {
        respond404("\u6587\u4EF6\u4E0D\u5B58\u5728\u6216\u5DF2\u8FC7\u671F", "\u63D0\u53D6\u7801\u65E0\u6548\u3001\u6587\u4EF6\u5DF2\u8FC7\u671F\uFF0C\u6216\u6240\u5728\u7FA4\u5DF2\u5173\u95ED\u5185\u7F51\u4E0B\u8F7D\u3002");
        return;
      }
      this._serveFile(req, res, file, { headOnly, forceDownload, canonicalPath: `/c/${encodeURIComponent(code)}` });
      return;
    }
    const portalMatch = /^\/g\/([^/]+)\/?$/.exec(pathname);
    if (portalMatch) {
      let token;
      try {
        token = decodeURIComponent(portalMatch[1]);
      } catch {
        respond404("\u94FE\u63A5\u65E0\u6548", "\u7FA4\u4E0B\u8F7D\u94FE\u63A5\u65E0\u6548\u3002");
        return;
      }
      const group = this._findGroupByToken(token);
      if (!group || !this.isGroupAccessible(group.botId, group.groupOpenid)) {
        respond404("\u9875\u9762\u4E0D\u53EF\u7528", "\u7FA4\u4E0B\u8F7D\u94FE\u63A5\u65E0\u6548\u3001\u5DF2\u91CD\u7F6E\uFF0C\u6216\u8BE5\u7FA4\u672A\u5F00\u542F\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u3002");
        return;
      }
      this._pruneRecords({
        ignoreSaveError: true,
        checkDisk: true,
        groupFilter: (f) => f.botId === group.botId && f.groupOpenid === group.groupOpenid
      });
      const files = this.index.files.filter((f) => f.botId === group.botId && f.groupOpenid === group.groupOpenid && this._isActive(f, now)).sort((a, b) => b.createdAt - a.createdAt);
      const policy = this.allowedGroups.get(scopeKeyOf(group.botId, group.groupOpenid));
      const label = (policy?.label || group.label || "").trim();
      const groupTitle = label || `QQ \u7FA4 \u2026${group.groupOpenid.slice(-6)}`;
      this._sendHtml(res, 200, renderGroupPortalPage({ groupTitle, token: group.token, files, now }), headOnly);
      return;
    }
    const apiMatch = /^\/g\/([^/]+)\/api\/files\/?$/.exec(pathname);
    if (apiMatch) {
      let token;
      try {
        token = decodeURIComponent(apiMatch[1]);
      } catch {
        this._recordFailure(ip);
        this._sendJson(res, 404, { ok: false, error: "NOT_FOUND" }, headOnly);
        return;
      }
      const group = this._findGroupByToken(token);
      if (!group || !this.isGroupAccessible(group.botId, group.groupOpenid)) {
        this._recordFailure(ip);
        this._sendJson(res, 404, { ok: false, error: "NOT_FOUND" }, headOnly);
        return;
      }
      this._pruneRecords({
        ignoreSaveError: true,
        checkDisk: true,
        groupFilter: (f) => f.botId === group.botId && f.groupOpenid === group.groupOpenid
      });
      const files = this.index.files.filter((f) => f.botId === group.botId && f.groupOpenid === group.groupOpenid && this._isActive(f, now)).sort((a, b) => b.createdAt - a.createdAt).map((f) => ({
        id: f.id,
        fileName: f.fileName,
        bytes: f.bytes,
        note: f.note || "",
        pickupCode: formatPickupCode(f.pickupCode),
        createdAt: f.createdAt,
        expiresAt: f.expiresAt,
        permanent: f.expiresAt === null,
        downloadCount: f.downloadCount || 0,
        previewable: isPreviewableFile(f.fileName),
        downloadPath: `/g/${encodeURIComponent(group.token)}/f/${encodeURIComponent(f.id)}/${encodeURIComponent(f.fileName)}`,
        forceDownloadPath: `/g/${encodeURIComponent(group.token)}/f/${encodeURIComponent(f.id)}/${encodeURIComponent(f.fileName)}?download=1`
      }));
      this._sendJson(res, 200, { ok: true, files }, headOnly);
      return;
    }
    const fileMatch = /^\/g\/([^/]+)\/f\/([^/]+)(?:\/[^/]*)?$/.exec(pathname);
    if (fileMatch) {
      let token, fileId;
      try {
        token = decodeURIComponent(fileMatch[1]);
        fileId = decodeURIComponent(fileMatch[2]);
      } catch {
        respond404("\u94FE\u63A5\u65E0\u6548", "\u4E0B\u8F7D\u94FE\u63A5\u683C\u5F0F\u65E0\u6548\u3002");
        return;
      }
      const group = this._findGroupByToken(token);
      if (!group || !this.isGroupAccessible(group.botId, group.groupOpenid) || !FILE_ID_RE.test(fileId)) {
        respond404("\u6587\u4EF6\u4E0D\u53EF\u7528", "\u4E0B\u8F7D\u94FE\u63A5\u65E0\u6548\u3001\u5DF2\u8FC7\u671F\uFF0C\u6216\u6240\u5728\u7FA4\u5DF2\u5173\u95ED\u5185\u7F51\u4E0B\u8F7D\u3002");
        return;
      }
      const file = this.index.files.find(
        (f) => f.id === fileId && f.botId === group.botId && f.groupOpenid === group.groupOpenid && this._isActive(f, now)
      );
      if (!file) {
        respond404("\u6587\u4EF6\u4E0D\u53EF\u7528", "\u672A\u627E\u5230\u8BE5\u6587\u4EF6\uFF0C\u53EF\u80FD\u5DF2\u8FC7\u671F\u6216\u5DF2\u88AB\u5220\u9664\u3002");
        return;
      }
      this._serveFile(req, res, file, {
        headOnly,
        forceDownload,
        canonicalPath: `/g/${encodeURIComponent(group.token)}/f/${encodeURIComponent(file.id)}/${encodeURIComponent(file.fileName)}`
      });
      return;
    }
    respond404("\u9875\u9762\u4E0D\u5B58\u5728", "\u8BF7\u68C0\u67E5\u5185\u7F51\u4E0B\u8F7D\u94FE\u63A5\u662F\u5426\u6B63\u786E\u3002");
  }
  _generatePickupCode(extraActive = null) {
    const active = new Set(this.index.files.map((f) => f.pickupCode));
    for (const code of this.inFlightPickupCodes) active.add(code);
    if (extraActive) for (const code of extraActive) active.add(code);
    for (let attempt = 0; attempt < 64; attempt++) {
      const bytes = (0, import_node_crypto3.randomBytes)(8);
      let code = "";
      for (let i = 0; i < 8; i++) code += PICKUP_ALPHABET[bytes[i] & 31];
      if (!active.has(code)) return code;
    }
    throw fault2("LAN_STORAGE_ERROR", "\u65E0\u6CD5\u751F\u6210\u552F\u4E00\u63D0\u53D6\u7801\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
  }
  _assertPermanentCapacity(botId, groupOpenid, incomingCount, incomingBytes) {
    let groupCount = 0, groupBytes = 0, totalCount = 0, totalBytes = 0;
    for (const f of this.index.files) {
      if (f.expiresAt !== null) continue;
      totalCount++;
      totalBytes += f.bytes;
      if (f.botId === botId && f.groupOpenid === groupOpenid) {
        groupCount++;
        groupBytes += f.bytes;
      }
    }
    if (groupCount + incomingCount > this.maxPermanentFilesPerGroup || groupBytes + incomingBytes > this.maxPermanentBytesPerGroup || totalCount + incomingCount > this.maxPermanentFilesTotal || totalBytes + incomingBytes > this.maxPermanentBytesTotal) {
      throw fault2("LAN_QUOTA_EXCEEDED", "\u672C\u7FA4\u6216\u5168\u5C40\u6C38\u4E45\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\u5DF2\u8FBE\u5BB9\u91CF\u4E0A\u9650\uFF0C\u8BF7\u5148\u5220\u9664\u65E7\u6587\u4EF6\u540E\u518D\u53D1\u5E03\u3002");
    }
  }
  _assertWritableScope(botId, groupOpenid, { requireRegistered = false } = {}) {
    if (!this.config.enabled) throw fault2("LAN_DOWNLOAD_DISABLED", "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u5DF2\u5173\u95ED\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u542F\u7528\u3002");
    if (this.state !== "running") throw fault2(this.errorCode || "LAN_SERVER_UNAVAILABLE", "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u672A\u5728\u8FD0\u884C\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u7684\u7AEF\u53E3\u4E0E\u670D\u52A1\u72B6\u6001\u3002");
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    if (requireRegistered ? !policy || policy.allowed !== true : policy && policy.allowed === false) {
      throw fault2("GROUP_LAN_DOWNLOAD_DISABLED", "\u76EE\u6807\u7FA4\u5DF2\u5173\u95ED\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u3002");
    }
    return policy;
  }
  _enforceQuotas(botId, groupOpenid, protectedIds = /* @__PURE__ */ new Set()) {
    let changed = false;
    const evictFrom = (filterFn, maxCount, maxBytes) => {
      const matching = this.index.files.filter((f) => f.expiresAt !== null && filterFn(f)).sort((a, b) => a.createdAt - b.createdAt);
      let count = matching.length;
      let totalBytes = matching.reduce((sum, f) => sum + f.bytes, 0);
      const dropIds = /* @__PURE__ */ new Set();
      for (const f of matching) {
        if (count <= maxCount && totalBytes <= maxBytes) break;
        if (protectedIds.has(f.id)) continue;
        dropIds.add(f.id);
        count--;
        totalBytes -= f.bytes;
        this.unlinkFileSafe(f.scopeHash, f.id);
      }
      if (dropIds.size) {
        this.index.files = this.index.files.filter((f) => !dropIds.has(f.id));
        changed = true;
      }
    };
    evictFrom((f) => f.botId === botId && f.groupOpenid === groupOpenid, this.maxTimedFilesPerGroup, this.maxTimedBytesPerGroup);
    evictFrom(() => true, this.maxTimedFilesTotal, this.maxTimedBytesTotal);
    return changed;
  }
  _pruneRecords({ ignoreSaveError = false, checkDisk = false, groupFilter = null } = {}) {
    this.ensureLoaded();
    const now = this.now();
    const kept = [];
    let removed = 0;
    let ioErrors = 0;
    for (const f of this.index.files) {
      if (f.expiresAt !== null && f.expiresAt <= now) {
        this.unlinkFileSafe(f.scopeHash, f.id);
        removed++;
        continue;
      }
      if (checkDisk && (!groupFilter || groupFilter(f))) {
        const st = this._statDiskFile(f.scopeHash, f.id);
        if (st.state === "missing") {
          removed++;
          continue;
        }
        if (st.state === "error") {
          ioErrors++;
        }
      }
      kept.push(f);
    }
    if (removed > 0) {
      this.index.files = kept;
      if (ignoreSaveError) {
        try {
          this.saveIndex();
        } catch {
          this.scheduleSave();
        }
      } else {
        this.saveIndex();
      }
    }
    return { removed, ioErrors };
  }
  pruneExpired({ ignoreSaveError = false, checkDisk = false, groupFilter = null } = {}) {
    return this._pruneRecords({ ignoreSaveError, checkDisk, groupFilter }).removed;
  }
  sweep() {
    try {
      this.ensureLoaded();
    } catch {
      return { expired: 0, orphans: 0 };
    }
    const { removed: expired, ioErrors } = this._pruneRecords({ ignoreSaveError: true, checkDisk: true });
    if (ioErrors > 0 || this.orphanSweepBlocked) {
      return { expired, orphans: 0 };
    }
    const validKeys = new Set(this.index.files.map((f) => `${f.scopeHash}/${f.id}.bin`));
    for (const key of this.inFlightDiskKeys) validKeys.add(key);
    let orphans = 0;
    const groupsRoot = import_node_path2.default.join(this.storageDir, "groups");
    try {
      for (const dirEntry of import_node_fs.default.readdirSync(groupsRoot, { withFileTypes: true })) {
        if (!dirEntry.isDirectory() || !/^[a-f0-9]{32}$/.test(dirEntry.name)) continue;
        const dirPath = import_node_path2.default.join(groupsRoot, dirEntry.name);
        for (const fileEntry of import_node_fs.default.readdirSync(dirPath, { withFileTypes: true })) {
          if (!fileEntry.isFile()) continue;
          const rel = `${dirEntry.name}/${fileEntry.name}`;
          if (!validKeys.has(rel)) {
            try {
              import_node_fs.default.unlinkSync(import_node_path2.default.join(dirPath, fileEntry.name));
              orphans++;
            } catch {
            }
          }
        }
      }
    } catch {
    }
    return { expired, orphans };
  }
  publishBuffers({ botId, groupOpenid, groupLabel = "", items = [], note = "", retentionDays, requestId = "", uploadedBy = "" }) {
    this.ensureLoaded();
    if (!this.config.enabled) throw fault2("LAN_DOWNLOAD_DISABLED", "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u5DF2\u5173\u95ED\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u542F\u7528\u3002");
    if (this.state !== "running") throw fault2(this.errorCode || "LAN_SERVER_UNAVAILABLE", "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u672A\u5728\u8FD0\u884C\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u7684\u7AEF\u53E3\u4E0E\u670D\u52A1\u72B6\u6001\u3002");
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE2.test(groupOpenid)) {
      throw fault2("INVALID_MEDIA", "\u76EE\u6807\u673A\u5668\u4EBA\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    }
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    if (policy && policy.allowed === false) {
      throw fault2("GROUP_LAN_DOWNLOAD_DISABLED", "\u76EE\u6807\u7FA4\u5DF2\u5173\u95ED\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u3002");
    }
    if (!Array.isArray(items) || items.length === 0) throw fault2("INVALID_MEDIA", "\u6CA1\u6709\u53EF\u53D1\u5E03\u7684\u6587\u4EF6\u3002");
    if (!policy) {
      this.allowedGroups.set(scopeKeyOf(botId, groupOpenid), { botId, groupOpenid, label: groupLabel, allowed: true });
    }
    const group = this.ensureGroupRecord(botId, groupOpenid, groupLabel || policy?.label || "");
    const effectiveDays = Number.isInteger(retentionDays) && retentionDays >= 0 && retentionDays <= 30 ? retentionDays : this.config.retentionDays;
    const now = this.now();
    const expiresAt = effectiveDays === 0 ? null : now + effectiveDays * DAY_MS2;
    const cleanNote = safeNote(note);
    const groupDir = import_node_path2.default.join(this.storageDir, "groups", group.scopeHash);
    const created = [];
    const writtenDiskPaths = [];
    const trackedDiskKeys = [];
    const trackedCodes = [];
    try {
      if (effectiveDays === 0) {
        const incomingBytes = items.reduce((sum, item) => sum + (Buffer.isBuffer(item?.buffer) ? item.buffer.length : 0), 0);
        this._assertPermanentCapacity(botId, groupOpenid, items.length, incomingBytes);
      }
      import_node_fs.default.mkdirSync(groupDir, { recursive: true });
      for (const item of items) {
        if (!item || !Buffer.isBuffer(item.buffer) || item.buffer.length < 1 || item.buffer.length > MAX_FILE_BYTES) {
          throw fault2("INVALID_MEDIA", "\u6587\u4EF6\u5185\u5BB9\u4E3A\u7A7A\u6216\u8D85\u8FC7 64 MiB \u4E0A\u9650\u3002");
        }
        const fileId = (0, import_node_crypto3.randomBytes)(12).toString("hex");
        const pickupCode = this._generatePickupCode();
        this.inFlightPickupCodes.add(pickupCode);
        trackedCodes.push(pickupCode);
        const fileName = sanitizeFileName2(item.fileName);
        const sha2562 = typeof item.sha256 === "string" && /^[a-f0-9]{64}$/.test(item.sha256) ? item.sha256 : (0, import_node_crypto3.createHash)("sha256").update(item.buffer).digest("hex");
        const diskPath = this.fileDiskPath(group.scopeHash, fileId);
        const diskKey = `${group.scopeHash}/${fileId}.bin`;
        const tmpName = `${fileId}.bin.${process.pid}.${++this.writeSeq}.tmp`;
        const tmpKey = `${group.scopeHash}/${tmpName}`;
        const tmpPath = import_node_path2.default.join(groupDir, tmpName);
        this.inFlightDiskKeys.add(diskKey);
        this.inFlightDiskKeys.add(tmpKey);
        trackedDiskKeys.push(diskKey, tmpKey);
        import_node_fs.default.writeFileSync(tmpPath, item.buffer);
        try {
          import_node_fs.default.renameSync(tmpPath, diskPath);
        } catch {
          import_node_fs.default.copyFileSync(tmpPath, diskPath);
          try {
            import_node_fs.default.unlinkSync(tmpPath);
          } catch {
          }
        }
        writtenDiskPaths.push(diskPath);
        const record = {
          id: fileId,
          pickupCode,
          botId,
          groupOpenid,
          scopeHash: group.scopeHash,
          fileName,
          mimeType: typeof item.mimeType === "string" ? item.mimeType.slice(0, 255) : safeDownloadMime(fileName),
          bytes: item.buffer.length,
          sha256: sha2562,
          note: cleanNote,
          requestId: typeof requestId === "string" ? requestId.slice(0, 160) : "",
          uploadedBy: typeof uploadedBy === "string" ? uploadedBy.slice(0, 160) : "",
          createdAt: now,
          expiresAt,
          downloadCount: 0
        };
        created.push(record);
      }
      this._assertWritableScope(botId, groupOpenid, { requireRegistered: true });
      if (effectiveDays === 0) {
        const batchBytes = created.reduce((sum, r) => sum + r.bytes, 0);
        this._assertPermanentCapacity(botId, groupOpenid, created.length, batchBytes);
      }
      for (const rec of created) {
        if (this._statDiskFile(rec.scopeHash, rec.id).state !== "present") {
          throw fault2("LAN_STORAGE_ERROR", "\u53D1\u5E03\u671F\u95F4\u672C\u5730\u6587\u4EF6\u4E22\u5931\u6216\u4E0D\u53EF\u8BFB\u53D6\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6B21\u53D1\u5E03\u3002");
        }
      }
      const createdIds = new Set(created.map((r) => r.id));
      for (const rec of created) this.index.files.push(rec);
      this.pruneExpired();
      if (effectiveDays !== 0) {
        this._enforceQuotas(botId, groupOpenid, createdIds);
      }
      this.saveIndex();
    } catch (err) {
      const createdIds = new Set(created.map((r) => r.id));
      this.index.files = this.index.files.filter((f) => !createdIds.has(f.id));
      for (const p of writtenDiskPaths) {
        try {
          import_node_fs.default.unlinkSync(p);
        } catch {
        }
      }
      if (BUSINESS_ERROR_CODES.has(err?.code)) throw err;
      throw fault2("LAN_STORAGE_ERROR", "\u4FDD\u5B58\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u672C\u673A\u78C1\u76D8\u7A7A\u95F4\u4E0E\u6743\u9650\u3002");
    } finally {
      for (const k of trackedDiskKeys) this.inFlightDiskKeys.delete(k);
      for (const c of trackedCodes) this.inFlightPickupCodes.delete(c);
    }
    return this._commitPublished(botId, groupOpenid, group, effectiveDays, created);
  }
  /**
   * Stream each catalog item from Cindy storage directly to disk one at a time,
   * dropping each buffer immediately after writing so peak memory stays at one
   * file. Any error rolls back all newly written files atomically.
   */
  async publishFromCatalog({ botId, groupOpenid, groupLabel = "", catalog, call, notify, note = "", retentionDays, requestId = "", uploadedBy = "" }) {
    this.ensureLoaded();
    if (!this.config.enabled) throw fault2("LAN_DOWNLOAD_DISABLED", "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u5DF2\u5173\u95ED\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u542F\u7528\u3002");
    if (this.state !== "running") throw fault2(this.errorCode || "LAN_SERVER_UNAVAILABLE", "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u672A\u5728\u8FD0\u884C\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u7684\u7AEF\u53E3\u4E0E\u670D\u52A1\u72B6\u6001\u3002");
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE2.test(groupOpenid)) {
      throw fault2("INVALID_MEDIA", "\u76EE\u6807\u673A\u5668\u4EBA\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    }
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    if (policy && policy.allowed === false) {
      throw fault2("GROUP_LAN_DOWNLOAD_DISABLED", "\u76EE\u6807\u7FA4\u5DF2\u5173\u95ED\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u3002");
    }
    if (!catalog || !catalog.count) throw fault2("INVALID_MEDIA", "\u6CA1\u6709\u53EF\u53D1\u5E03\u7684\u6587\u4EF6\u3002");
    if (!policy) {
      this.allowedGroups.set(scopeKeyOf(botId, groupOpenid), { botId, groupOpenid, label: groupLabel, allowed: true });
    }
    const group = this.ensureGroupRecord(botId, groupOpenid, groupLabel || policy?.label || "");
    const effectiveDays = Number.isInteger(retentionDays) && retentionDays >= 0 && retentionDays <= 30 ? retentionDays : this.config.retentionDays;
    const now = this.now();
    const expiresAt = effectiveDays === 0 ? null : now + effectiveDays * DAY_MS2;
    const cleanNote = safeNote(note);
    const groupDir = import_node_path2.default.join(this.storageDir, "groups", group.scopeHash);
    const created = [];
    const writtenDiskPaths = [];
    const trackedDiskKeys = [];
    const trackedCodes = [];
    try {
      const knownHandoffBytes = (catalog.handoffs || []).reduce(
        (sum, h) => sum + (Number.isSafeInteger(h?.size) && h.size > 0 ? h.size : 0),
        0
      );
      if (effectiveDays === 0) {
        this._assertPermanentCapacity(botId, groupOpenid, catalog.count, knownHandoffBytes);
      }
      let writtenBytes = 0;
      import_node_fs.default.mkdirSync(groupDir, { recursive: true });
      await readCatalogItems({
        catalog,
        call,
        notify,
        visit: async (source) => {
          if (!Buffer.isBuffer(source.buffer) || source.buffer.length < 1 || source.buffer.length > MAX_FILE_BYTES) {
            throw fault2("INVALID_MEDIA", "\u6587\u4EF6\u5185\u5BB9\u4E3A\u7A7A\u6216\u8D85\u8FC7 64 MiB \u4E0A\u9650\u3002");
          }
          if (effectiveDays === 0) {
            const projectedBytes = Math.max(knownHandoffBytes, writtenBytes + source.buffer.length);
            this._assertPermanentCapacity(botId, groupOpenid, Math.max(catalog.count, created.length + 1), projectedBytes);
          }
          const fileId = (0, import_node_crypto3.randomBytes)(12).toString("hex");
          const pickupCode = this._generatePickupCode();
          this.inFlightPickupCodes.add(pickupCode);
          trackedCodes.push(pickupCode);
          const fileName = sanitizeFileName2(source.fileName);
          const diskPath = this.fileDiskPath(group.scopeHash, fileId);
          const diskKey = `${group.scopeHash}/${fileId}.bin`;
          const tmpName = `${fileId}.bin.${process.pid}.${++this.writeSeq}.tmp`;
          const tmpKey = `${group.scopeHash}/${tmpName}`;
          const tmpPath = import_node_path2.default.join(groupDir, tmpName);
          this.inFlightDiskKeys.add(diskKey);
          this.inFlightDiskKeys.add(tmpKey);
          trackedDiskKeys.push(diskKey, tmpKey);
          import_node_fs.default.writeFileSync(tmpPath, source.buffer);
          try {
            import_node_fs.default.renameSync(tmpPath, diskPath);
          } catch {
            import_node_fs.default.copyFileSync(tmpPath, diskPath);
            try {
              import_node_fs.default.unlinkSync(tmpPath);
            } catch {
            }
          }
          writtenDiskPaths.push(diskPath);
          writtenBytes += source.buffer.length;
          created.push({
            id: fileId,
            pickupCode,
            botId,
            groupOpenid,
            scopeHash: group.scopeHash,
            fileName,
            mimeType: typeof source.mimeType === "string" && source.mimeType ? source.mimeType.slice(0, 255) : safeDownloadMime(fileName),
            bytes: source.buffer.length,
            sha256: source.sha256,
            note: cleanNote,
            requestId: typeof requestId === "string" ? requestId.slice(0, 160) : "",
            uploadedBy: typeof uploadedBy === "string" ? uploadedBy.slice(0, 160) : "",
            createdAt: now,
            expiresAt,
            downloadCount: 0
          });
        }
      });
      this._assertWritableScope(botId, groupOpenid, { requireRegistered: true });
      if (effectiveDays === 0) {
        const batchBytes = created.reduce((sum, r) => sum + r.bytes, 0);
        this._assertPermanentCapacity(botId, groupOpenid, created.length, batchBytes);
      }
      for (const rec of created) {
        if (this._statDiskFile(rec.scopeHash, rec.id).state !== "present") {
          throw fault2("LAN_STORAGE_ERROR", "\u53D1\u5E03\u671F\u95F4\u672C\u5730\u6587\u4EF6\u4E22\u5931\u6216\u4E0D\u53EF\u8BFB\u53D6\uFF0C\u5DF2\u56DE\u6EDA\u672C\u6B21\u53D1\u5E03\u3002");
        }
      }
      const createdIds = new Set(created.map((r) => r.id));
      for (const rec of created) this.index.files.push(rec);
      this.pruneExpired();
      if (effectiveDays !== 0) {
        this._enforceQuotas(botId, groupOpenid, createdIds);
      }
      this.saveIndex();
    } catch (err) {
      const createdIds = new Set(created.map((r) => r.id));
      this.index.files = this.index.files.filter((f) => !createdIds.has(f.id));
      for (const p of writtenDiskPaths) {
        try {
          import_node_fs.default.unlinkSync(p);
        } catch {
        }
      }
      if (BUSINESS_ERROR_CODES.has(err?.code)) throw err;
      throw fault2("LAN_STORAGE_ERROR", "\u4FDD\u5B58\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u672C\u673A\u78C1\u76D8\u7A7A\u95F4\u4E0E\u6743\u9650\u3002");
    } finally {
      for (const k of trackedDiskKeys) this.inFlightDiskKeys.delete(k);
      for (const c of trackedCodes) this.inFlightPickupCodes.delete(c);
    }
    return this._commitPublished(botId, groupOpenid, group, effectiveDays, created);
  }
  _commitPublished(botId, groupOpenid, group, effectiveDays, created) {
    const net = this.baseUrlInfo();
    const groupPortalUrl = this.portalUrlFor(group.token);
    return {
      ok: true,
      bot_id: botId,
      group_openid: groupOpenid,
      group_label: group.label || "",
      server_home_url: `${net.baseUrl}/`,
      group_portal_url: groupPortalUrl,
      display_host: net.displayHost,
      retention_days: effectiveDays,
      permanent: effectiveDays === 0,
      files: created.map((f) => ({
        file_id: f.id,
        file_name: f.fileName,
        bytes: f.bytes,
        sha256: f.sha256,
        pickup_code: formatPickupCode(f.pickupCode),
        previewable: isPreviewableFile(f.fileName),
        download_url: this.downloadUrlFor(group.token, f),
        note: f.note || "",
        created_at: f.createdAt,
        expires_at: f.expiresAt,
        permanent: f.expiresAt === null
      }))
    };
  }
  listGroupFiles({ botId, groupOpenid, limit = 50, offset = 0 }) {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE2.test(groupOpenid)) {
      throw fault2("INVALID_MEDIA", "\u76EE\u6807\u673A\u5668\u4EBA\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    }
    this._pruneRecords({
      checkDisk: true,
      groupFilter: (f) => f.botId === botId && f.groupOpenid === groupOpenid
    });
    const now = this.now();
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    const allowed = policy ? policy.allowed === true : true;
    const group = this.ensureGroupRecord(botId, groupOpenid, policy?.label || "");
    const capped = Number.isInteger(limit) && limit >= 1 && limit <= 200 ? limit : 50;
    const safeOffset = Number.isInteger(offset) && offset >= 0 ? offset : 0;
    const all = this.index.files.filter((f) => f.botId === botId && f.groupOpenid === groupOpenid && this._isActive(f, now)).sort((a, b) => b.createdAt - a.createdAt);
    const page = all.slice(safeOffset, safeOffset + capped);
    const net = this.baseUrlInfo();
    const groupPortalUrl = this.state === "running" && allowed ? this.portalUrlFor(group.token) : "";
    return {
      bot_id: botId,
      group_openid: groupOpenid,
      group_label: group.label || "",
      lan_enabled: this.config.enabled,
      server_running: this.state === "running",
      allow_lan_download: allowed,
      server_home_url: this.state === "running" ? `${net.baseUrl}/` : "",
      group_portal_url: groupPortalUrl,
      display_host: this.state === "running" ? net.displayHost : "",
      total_count: all.length,
      total_bytes: all.reduce((sum, f) => sum + f.bytes, 0),
      offset: safeOffset,
      limit: capped,
      has_more: safeOffset + page.length < all.length,
      files: page.map((f) => ({
        file_id: f.id,
        file_name: f.fileName,
        bytes: f.bytes,
        sha256: f.sha256,
        pickup_code: formatPickupCode(f.pickupCode),
        previewable: isPreviewableFile(f.fileName),
        download_url: groupPortalUrl ? this.downloadUrlFor(group.token, f) : "",
        note: f.note || "",
        created_at: f.createdAt,
        expires_at: f.expiresAt,
        permanent: f.expiresAt === null,
        download_count: f.downloadCount || 0
      }))
    };
  }
  deleteFile({ botId, groupOpenid, fileId }) {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE2.test(groupOpenid) || typeof fileId !== "string" || !FILE_ID_RE.test(fileId)) {
      throw fault2("LAN_FILE_NOT_FOUND", "\u6587\u4EF6\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    }
    const idx = this.index.files.findIndex((f) => f.id === fileId && f.botId === botId && f.groupOpenid === groupOpenid);
    if (idx < 0) throw fault2("LAN_FILE_NOT_FOUND", "\u672A\u627E\u5230\u8BE5\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\uFF0C\u53EF\u80FD\u5DF2\u8FC7\u671F\u3001\u5DF2\u5220\u9664\u6216\u4E0D\u5C5E\u4E8E\u76EE\u6807\u7FA4\u3002");
    const [removed] = this.index.files.splice(idx, 1);
    this.unlinkFileSafe(removed.scopeHash, removed.id);
    this.saveIndex();
    return { ok: true, bot_id: botId, group_openid: groupOpenid, file_id: removed.id, file_name: removed.fileName };
  }
  clearGroupFiles({ botId, groupOpenid }) {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE2.test(groupOpenid)) {
      throw fault2("INVALID_MEDIA", "\u76EE\u6807\u673A\u5668\u4EBA\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    }
    const kept = [];
    let deleted = 0;
    for (const f of this.index.files) {
      if (f.botId === botId && f.groupOpenid === groupOpenid) {
        this.unlinkFileSafe(f.scopeHash, f.id);
        deleted++;
      } else {
        kept.push(f);
      }
    }
    if (deleted > 0) {
      this.index.files = kept;
      this.saveIndex();
    }
    return { ok: true, bot_id: botId, group_openid: groupOpenid, deleted };
  }
  rotateGroupToken({ botId, groupOpenid }) {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE2.test(groupOpenid)) {
      throw fault2("INVALID_MEDIA", "\u76EE\u6807\u673A\u5668\u4EBA\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    }
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    const group = this.ensureGroupRecord(botId, groupOpenid, policy?.label || "");
    group.token = (0, import_node_crypto3.randomBytes)(24).toString("base64url");
    group.rotatedAt = this.now();
    const used = new Set(this.index.files.map((f) => f.pickupCode));
    let rotatedFiles = 0;
    for (const f of this.index.files) {
      if (f.botId === botId && f.groupOpenid === groupOpenid) {
        const nextCode = this._generatePickupCode(used);
        used.add(nextCode);
        f.pickupCode = nextCode;
        rotatedFiles++;
      }
    }
    this.saveIndex();
    const running = this.state === "running" && (policy ? policy.allowed === true : true);
    return {
      ok: true,
      bot_id: botId,
      group_openid: groupOpenid,
      group_portal_url: running ? this.portalUrlFor(group.token) : "",
      rotated_at: group.rotatedAt,
      rotated_files: rotatedFiles
    };
  }
  statusSnapshot(scopeFilter = null) {
    let indexReady = true;
    try {
      this.ensureLoaded();
      this.pruneExpired({ ignoreSaveError: true });
    } catch {
      indexReady = false;
    }
    const now = this.now();
    const net = this.baseUrlInfo();
    const counts = /* @__PURE__ */ new Map();
    let totalFiles = 0, totalBytes = 0;
    if (indexReady) {
      for (const f of this.index.files) {
        if (!this._isActive(f, now)) continue;
        const key = scopeKeyOf(f.botId, f.groupOpenid);
        if (scopeFilter && !scopeFilter(f.botId, f.groupOpenid)) continue;
        totalFiles++;
        totalBytes += f.bytes;
        const entry = counts.get(key) || { fileCount: 0, totalBytes: 0 };
        entry.fileCount++;
        entry.totalBytes += f.bytes;
        counts.set(key, entry);
      }
    }
    const groups = {};
    for (const [key, policy] of this.allowedGroups.entries()) {
      if (scopeFilter && !scopeFilter(policy.botId, policy.groupOpenid)) continue;
      const rec = this.index.groups[key];
      const stats = counts.get(key) || { fileCount: 0, totalBytes: 0 };
      const portalUrl = this.state === "running" && policy.allowed && rec ? this.portalUrlFor(rec.token) : "";
      groups[key] = {
        botId: policy.botId,
        groupOpenid: policy.groupOpenid,
        label: policy.label || rec?.label || "",
        allowed: policy.allowed === true,
        portalUrl,
        fileCount: stats.fileCount,
        totalBytes: stats.totalBytes
      };
    }
    return {
      enabled: this.config.enabled,
      running: this.state === "running",
      state: this.state,
      code: this.errorCode,
      port: this.listeningPort ?? this.config.port,
      configuredPort: this.config.port,
      publicHost: this.config.publicHost,
      detectedIp: net.preferredIp,
      lanIpUnavailable: net.lanIpUnavailable,
      detectedIps: net.candidates,
      baseUrl: this.state === "running" ? net.baseUrl : "",
      displayHost: this.state === "running" ? net.displayHost : "",
      retentionDays: this.config.retentionDays,
      totalFiles,
      totalBytes,
      groups
    };
  }
};

// src/doc-status.mjs
var import_node_fs2 = __toESM(require("node:fs"), 1);
var import_node_path3 = __toESM(require("node:path"), 1);
var MAX_ITEMS = 200;
var MAX_INDEX_BYTES = 2 * 1024 * 1024;
var clean = (value, max = 120) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
function isWithinDir(parentReal, childReal) {
  const rel = import_node_path3.default.relative(parentReal, childReal);
  return rel !== "" && !rel.startsWith("..") && !import_node_path3.default.isAbsolute(rel);
}
function safeReadIndexFile(projectDir) {
  let realProject;
  try {
    realProject = import_node_fs2.default.realpathSync(projectDir);
  } catch {
    return { status: "missing" };
  }
  const proposalsDir = import_node_path3.default.join(realProject, "proposals");
  let proposalsStat;
  try {
    proposalsStat = import_node_fs2.default.lstatSync(proposalsDir);
  } catch {
    return { status: "missing" };
  }
  if (proposalsStat.isSymbolicLink() || !proposalsStat.isDirectory()) {
    return { status: "blocked" };
  }
  let realProposals;
  try {
    realProposals = import_node_fs2.default.realpathSync(proposalsDir);
  } catch {
    return { status: "missing" };
  }
  if (!isWithinDir(realProject, realProposals)) {
    return { status: "blocked" };
  }
  const indexPath = import_node_path3.default.join(realProposals, "index.json");
  let indexStat;
  try {
    indexStat = import_node_fs2.default.lstatSync(indexPath);
  } catch {
    return { status: "missing" };
  }
  if (indexStat.isSymbolicLink() || !indexStat.isFile()) {
    return { status: "blocked" };
  }
  let realIndex;
  try {
    realIndex = import_node_fs2.default.realpathSync(indexPath);
  } catch {
    return { status: "missing" };
  }
  if (!isWithinDir(realProposals, realIndex) || !isWithinDir(realProject, realIndex)) {
    return { status: "blocked" };
  }
  let fd;
  try {
    fd = import_node_fs2.default.openSync(realIndex, "r");
    const fstat = import_node_fs2.default.fstatSync(fd);
    if (!fstat.isFile()) {
      return { status: "blocked" };
    }
    if (fstat.size > MAX_INDEX_BYTES) {
      return { status: "error", code: "INDEX_TOO_LARGE" };
    }
    const chunks = [];
    let totalRead = 0;
    const buf = Buffer.allocUnsafe(65536);
    while (true) {
      const n = import_node_fs2.default.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      totalRead += n;
      if (totalRead > MAX_INDEX_BYTES) {
        return { status: "error", code: "INDEX_TOO_LARGE" };
      }
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    const rawText = Buffer.concat(chunks, totalRead).toString("utf8");
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.items)) {
      return { status: "error", code: "INDEX_INVALID" };
    }
    return { status: "ok", parsed };
  } catch {
    return { status: "error", code: "INDEX_INVALID" };
  } finally {
    if (fd !== void 0) {
      try {
        import_node_fs2.default.closeSync(fd);
      } catch {
      }
    }
  }
}
function readProposalsFromProjects(params = {}) {
  const projects = Array.isArray(params?.projects) ? params.projects : [];
  const query = clean(params?.query, 80).toLowerCase();
  const seenProjects = /* @__PURE__ */ new Set();
  const byProjectAndId = /* @__PURE__ */ new Map();
  let indexFound = 0;
  let indexErrors = 0;
  let matchedProjects = 0;
  for (const entry of projects) {
    const rawDir = typeof entry === "string" ? entry : entry?.projectId;
    if (typeof rawDir !== "string" || !rawDir.trim() || rawDir.includes("\0")) continue;
    const normalized = import_node_path3.default.resolve(rawDir.trim());
    const projKey = process.platform === "win32" ? normalized.toLowerCase() : normalized;
    if (seenProjects.has(projKey)) continue;
    seenProjects.add(projKey);
    const readRes = safeReadIndexFile(normalized);
    if (readRes.status === "missing") continue;
    if (readRes.status === "error" || readRes.status === "blocked") {
      indexErrors += 1;
      continue;
    }
    indexFound += 1;
    matchedProjects += 1;
    const groupLabel = typeof entry === "object" ? clean(entry?.groupLabel, 60) : "";
    for (const item of readRes.parsed.items) {
      if (!item || typeof item !== "object") continue;
      const id = clean(item.id, 64);
      if (!id) continue;
      const rec = {
        id,
        title: clean(item.title, 80) || "(\u672A\u547D\u540D)",
        status: clean(item.status, 32) || "\u7B56\u5212\u5B9A\u7A3F\u4E2D",
        version: clean(item.version, 24),
        domain: clean(item.domain, 16) || "BY",
        source: clean(item.source, 160),
        updatedAt: clean(item.updatedAt, 32),
        branch: clean(item.branch, 80),
        svnRev: clean(item.svnRev, 32),
        groupLabel
      };
      const compositeKey = `${projKey}::${id}`;
      const prev = byProjectAndId.get(compositeKey);
      if (!prev || rec.updatedAt > prev.updatedAt) {
        byProjectAndId.set(compositeKey, rec);
      }
    }
  }
  let all = [...byProjectAndId.values()].sort((a, b) => {
    const cmp = (b.updatedAt || "").localeCompare(a.updatedAt || "");
    if (cmp !== 0) return cmp;
    const idCmp = (b.id || "").localeCompare(a.id || "");
    return idCmp !== 0 ? idCmp : (a.groupLabel || "").localeCompare(b.groupLabel || "");
  });
  if (query) {
    all = all.filter(
      (item) => item.id.toLowerCase().includes(query) || item.title.toLowerCase().includes(query) || item.status.toLowerCase().includes(query) || item.groupLabel && item.groupLabel.toLowerCase().includes(query)
    );
  }
  return {
    indexFound,
    indexErrors,
    projectCount: matchedProjects,
    total: all.length,
    items: all.slice(0, MAX_ITEMS)
  };
}

// src/qq-fleet.mjs
var QQBotFleet = class {
  constructor(makeBot, notify, loadImages, storage, lanOptions) {
    this.notify = notify;
    this.storage = storage;
    this.inFlightHandoffRefs = new HandoffInFlight();
    this.lanServer = new LanFileServer(lanOptions);
    this.bridges = new Map(BOT_IDS.map((id) => [id, new QQClientBridge(makeBot, (method, params) => notify(method, { ...params, botId: id }), loadImages, storage, this.inFlightHandoffRefs)]));
  }
  storageCall() {
    if (this.storage !== void 0) return typeof this.storage === "function" ? this.storage() : this.storage;
    return hostStorage();
  }
  async publishLanFiles(params = {}) {
    const handoffs = Array.isArray(params?.cindy_handoff_files) ? params.cindy_handoff_files : [];
    const refs = handoffs.map((file) => file?.ref).filter((ref) => typeof ref === "string" && HANDOFF_REF_RE.test(ref));
    for (const ref of refs) this.inFlightHandoffRefs.add(ref);
    const storage = this.storageCall();
    try {
      if (!storage) throw fault2("STORAGE_UNSUPPORTED", "\u5F53\u524D Cindy \u5BBF\u4E3B\u4E0D\u652F\u6301\u5B58\u50A8\u8BFB\u53D6\uFF0C\u672A\u80FD\u53D1\u5E03\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\u3002");
      const catalog = outboundCatalog({ attachments: params.attachments, cindy_handoff_files: handoffs });
      if (!catalog.count) throw fault2("INVALID_MEDIA", "\u6CA1\u6709\u53EF\u53D1\u5E03\u7684\u6587\u4EF6\u3002");
      const requestId = typeof params.requestId === "string" && params.requestId.length <= 160 ? params.requestId : "";
      return await this.lanServer.publishFromCatalog({
        botId: params.botId,
        groupOpenid: params.groupId,
        groupLabel: typeof params.groupLabel === "string" ? params.groupLabel : "",
        catalog,
        call: storage,
        notify: (event) => this.notify?.("qq/progress", { requestId, ...event }),
        note: params.note,
        retentionDays: params.retentionDays,
        requestId,
        uploadedBy: params.uploadedBy
      });
    } finally {
      await deleteHandoffCopies(storage, refs);
      for (const ref of refs) this.inFlightHandoffRefs.delete(ref);
    }
  }
  async request(method, params = {}, secrets = {}) {
    if (method === "qq/sweep-handoff") return this.sweepHandoff(params);
    if (method === "lan/configure") return this.lanServer.configure(params);
    if (method === "lan/status") return this.lanServer.statusSnapshot();
    if (method === "lan/publish") return this.publishLanFiles(params);
    if (method === "lan/list") return this.lanServer.listGroupFiles(params);
    if (method === "lan/delete") return this.lanServer.deleteFile(params);
    if (method === "lan/clear-group") return this.lanServer.clearGroupFiles(params);
    if (method === "lan/rotate-token") return this.lanServer.rotateGroupToken(params);
    if (method === "doc/list") return readProposalsFromProjects(params);
    const connectId = BOT_IDS.find((id2) => connectMethod(id2) === method);
    const id = connectId || params.botId || "bot1", b = this.bridges.get(id);
    if (!b || connectId && params.botId && params.botId !== connectId) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u3002");
    if (connectId) {
      if ([...this.bridges.entries()].some(([other, client]) => other !== id && client.appId && client.appId === params.appId)) throw fault2("BOT_APP_DUPLICATE", "\u540C\u4E00\u673A\u5668\u4EBA\u5DF2\u8FDE\u63A5\u3002");
      return b.connect(params, secrets[secretKey(id)]);
    }
    if (method === "qq/disconnect") return b.disconnect();
    if (method === "qq/ack") return b.acknowledge(params);
    if (method === "qq/command-reply") return b.commandReply(params);
    if (method === "qq/reply") return b.reply(params);
    if (method === "qq/final-active") return b.finalActive(params);
    if (method === "qq/send-group") return b.sendGroup(params);
    if (method === "qq/send-private-notice") return b.sendPrivateNotice(params);
    if (method === "qq/images") return b.prepareImages(params);
    if (method === "qq/image-chunk") return b.imageChunk(params);
    if (method === "qq/images-release") return b.releaseImages(params);
    if (method === "qq/prepare-media") return b.prepareMedia(params);
    if (method === "qq/cleanup-handoff") return b.cleanupHandoff(params);
    if (method === "qq/status") return { connected: b.client !== null, appId: b.appId, ...params.health ? { state: b.connectionState || "idle", code: b.connectionCode || "", epoch: b.epoch, gateway: b.gatewaySnapshot() } : {} };
    throw fault2("METHOD_NOT_FOUND", "\u4E0D\u652F\u6301\u7684\u65B9\u6CD5\u3002");
  }
  gatewaySnapshots() {
    const bots = {};
    for (const [id, b] of this.bridges) {
      if (b.client !== null || b.lastGatewayAppId) {
        bots[id] = { epoch: b.epoch, gateway: b.gatewaySnapshot() };
      }
    }
    return bots;
  }
  async sweepHandoff(params = {}) {
    for (const bridge3 of this.bridges.values()) bridge3.pruneInbound();
    try {
      this.lanServer.sweep();
    } catch {
    }
    const bridge2 = this.bridges.get("bot1");
    return bridge2 ? bridge2.sweepHandoff(params) : { swept: 0 };
  }
  disconnect() {
    for (const b of this.bridges.values()) b.disconnect();
    void this.lanServer.close().catch(() => {
    });
  }
};

// src/worker.mjs
installGatewayWatchdog(GatewayConnection);
var output = (value) => process.stdout.write(JSON.stringify(value) + "\n");
var bridge = new QQBotFleet((options) => new QQBot(options), (method, params) => output({ jsonrpc: "2.0", method, params }));
setInterval(() => output({ jsonrpc: "2.0", method: "qq/tick", params: { bots: bridge.gatewaySnapshots() } }), 15e3).unref();
import_node_readline.default.createInterface({ input: process.stdin }).on("line", async (line) => {
  let request2;
  try {
    request2 = JSON.parse(line);
  } catch {
    output({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } });
    return;
  }
  if (request2.id === void 0) return;
  try {
    const result = await bridge.request(request2.method, request2.params || {}, request2.cindy?.secrets);
    output({ jsonrpc: "2.0", id: request2.id, result });
  } catch (error) {
    if (error.code === "METHOD_NOT_FOUND") {
      output({ jsonrpc: "2.0", id: request2.id, error: { code: -32601, message: "Method not found" } });
      return;
    }
    const code = ["QQ_SECRET_REQUIRED", "QQ_NOT_CONNECTED", "PERMISSION_DENIED", "INVALID_REPLY", "REPLY_CONFLICT", "QQ_SEND_UNCERTAIN", "BOT_CONFIG_INVALID", "BOT_APP_DUPLICATE", "INVALID_GROUP_MESSAGE", "GROUP_MESSAGE_CONFLICT", "INVALID_ADMIN_NOTICE", "ADMIN_NOTICE_CONFLICT", "ADMIN_NOTICE_INBOX_FULL", "FINAL_STATE_REQUIRED", "FINAL_CONFLICT", "FINAL_INBOX_FULL", "GROUP_IMAGE_SEND_DISABLED", "GROUP_FILE_SEND_DISABLED", "C2C_IMAGE_SEND_DISABLED", "C2C_FILE_SEND_DISABLED", "LAN_DOWNLOAD_DISABLED", "GROUP_LAN_DOWNLOAD_DISABLED", "LAN_SERVER_UNAVAILABLE", "LAN_PORT_IN_USE", "LAN_PORT_FORBIDDEN", "LAN_FILE_NOT_FOUND", "LAN_STORAGE_ERROR", "LAN_QUOTA_EXCEEDED", "STORAGE_UNSUPPORTED", "MEDIA_UNAVAILABLE", "HANDOFF_UNAVAILABLE", "MEDIA_TOO_LARGE", "INVALID_MEDIA", "QQ_UPLOAD_FAILED", "QQ_UPLOAD_DAILY_LIMIT"].includes(error.code) || /^(IMAGE_[A-Z_]+|QQ_API_\d{3,10}|QQ_HTTP_4\d\d)$/.test(error.code || "") ? error.code : "QQ_REQUEST_FAILED";
    output({ jsonrpc: "2.0", id: request2.id, error: { code: -32e3, message: code } });
  }
});
process.stdin.on("end", () => {
  bridge.disconnect();
  process.exit(0);
});
process.on("SIGTERM", () => {
  bridge.disconnect();
  process.exit(0);
});
