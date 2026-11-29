// Stands in for the geoip-api service the backend asks for the client's
// location (GET /:ip): everyone browsing the e2e stack is in Berlin.
import http from 'node:http'

const port = Number(process.env.GEOIP_STUB_PORT)
const BERLIN = { country: 'DE', latitude: 52.52, longitude: 13.405 }

http
  .createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(BERLIN))
  })
  .listen(port, () => console.log(`geoip stub on :${port}`))
