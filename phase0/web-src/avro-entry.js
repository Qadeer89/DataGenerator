import avro from 'avsc';
const schema = { type: 'record', name: 'Customer', fields: [
  { name: 'id', type: 'long' }, { name: 'uuid', type: 'string' }, { name: 'name', type: 'string' }, { name: 'email', type: 'string' }, { name: 'phone', type: 'string' },
  { name: 'dob_days', type: 'int' }, { name: 'city', type: ['null', 'string'] }, { name: 'amount', type: 'double' }, { name: 'status', type: 'string' }, { name: 'created_ms', type: 'long' }] };
// Streams the container through BlockEncoder 'data' events (no whole-file Blob), returns chunks as ArrayBuffers.
window.AvroSpike = { build: (rows) => new Promise((resolve, reject) => {
  const enc = new avro.streams.BlockEncoder(schema); const parts = []; let bytes = 0; const t0 = performance.now();
  enc.on('data', b => { const u = new Uint8Array(b); parts.push(u); bytes += u.length; }); enc.on('error', reject);
  enc.on('end', () => resolve({ ms: performance.now() - t0, bytes, blob: new Blob(parts) }));
  const cities = ['Lahore', 'Karachi', 'London', null];
  for (let i = 0; i < rows; i++) enc.write({ id: i + 1, uuid: 'u-' + i, name: 'Name ' + (i % 3600), email: 'n' + i + '@example.com', phone: '+92 300 000' + String(i % 10000).padStart(4, '0'),
    dob_days: i % 20000, city: cities[i % 4], amount: Math.round((i * 7919) % 100000) / 100, status: ['active', 'pending'][i % 2], created_ms: 1577836800000 + i * 1000 });
  enc.end(); }) };
window.AvroSpike.ready = true;
