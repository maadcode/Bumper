/**
 * BUMPER - Servidor HTTP + Servidor WebSocket Multijugador Resiliente (Cero Dependencias)
 * Permite jugar en múltiples pestañas, distintos navegadores o en red local / Internet,
 * manteniendo el estado de la sala ante recargas de página (F5) o microcortes de red.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// Servidor HTTP estático
const server = http.createServer((req, res) => {
  const safeUrl = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const filePath = path.join(ROOT, safeUrl);

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

// ============================================================================
// Servidor WebSocket RFC 6455 nativo con caché de estado de sala para reconexiones
// ============================================================================
const clients = new Set();
const roomStateCache = new Map(); // roomId -> { lastWorldStatePacket, updatedAt }

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }

  const acceptKey = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${acceptKey}`,
    '\r\n'
  ];

  socket.write(headers.join('\r\n'));
  socket.setNoDelay(true);
  clients.add(socket);

  let buffer = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);

    while (buffer.length >= 2) {
      const firstByte = buffer[0];
      const secondByte = buffer[1];
      const opcode = firstByte & 0x0f;
      const isMasked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (opcode === 0x08) {
        clients.delete(socket);
        socket.end();
        return;
      }

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        payloadLen = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLength = isMasked ? 4 : 0;
      if (buffer.length < offset + maskLength + payloadLen) {
        return;
      }

      let payload = buffer.subarray(offset + maskLength, offset + maskLength + payloadLen);
      if (isMasked) {
        const mask = buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ mask[i % 4];
        }
        payload = unmasked;
      }

      buffer = buffer.subarray(offset + maskLength + payloadLen);

      if (opcode === 0x01) {
        const text = payload.toString('utf8');
        handleIncomingText(socket, text);
        broadcastToOthers(socket, text);
      } else if (opcode === 0x09) {
        sendFrame(socket, payload, 0x0a);
      }
    }
  });

  socket.on('close', () => clients.delete(socket));
  socket.on('error', () => clients.delete(socket));
});

function handleIncomingText(socket, text) {
  try {
    const msg = JSON.parse(text);
    if (!msg) return;

    if (msg.type === 'WORLD_STATE' && msg.roomId) {
      roomStateCache.set(msg.roomId, {
        packetText: text,
        updatedAt: Date.now()
      });
    } else if (msg.type === 'REJOIN_REQUEST' && msg.roomId) {
      const cached = roomStateCache.get(msg.roomId);
      if (cached && Date.now() - cached.updatedAt < 120000) {
        sendFrame(socket, Buffer.from(cached.packetText, 'utf8'), 0x01);
      }
    }
  } catch (e) {}
}

function sendFrame(socket, dataBuffer, opcode = 0x01) {
  if (socket.destroyed) return;
  const payload = Buffer.isBuffer(dataBuffer) ? dataBuffer : Buffer.from(dataBuffer, 'utf8');
  const len = payload.length;
  let header;

  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  try {
    socket.write(Buffer.concat([header, payload]));
  } catch (e) {}
}

function broadcastToOthers(senderSocket, textMessage) {
  const payload = Buffer.from(textMessage, 'utf8');
  for (const client of clients) {
    if (client !== senderSocket && !client.destroyed) {
      sendFrame(client, payload, 0x01);
    }
  }
}

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

server.listen(PORT, '0.0.0.0', () => {
  const lanIP = getLocalIP();
  console.log('==========================================================');
  console.log(' 🚗 BUMPER - Servidor Multijugador Activo');
  console.log(` 👉 En esta PC:    http://localhost:${PORT}`);
  console.log(` 👉 En Red Local:  http://${lanIP}:${PORT}`);
  console.log('==========================================================');
});
