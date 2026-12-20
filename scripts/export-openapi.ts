import fs from 'fs';
import { openapi } from '../src/docs/openapi';
const spec = { ...openapi, servers: [{ url: 'http://localhost:4000/api/v1' }] };
fs.writeFileSync('docs/openapi.json', JSON.stringify(spec, null, 2));
console.log('wrote docs/openapi.json — import it into Postman (File → Import)');
