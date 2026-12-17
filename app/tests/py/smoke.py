import sys, json, hashlib
sys.path.insert(0, 'public/py')
import tdg_engine as e
e.configure(open('src/lib/limits.json').read())
types = ['sequence','integer','float','boolean','date','uuid','enum','first_name','last_name','full_name','email','phone','street_address','city','country','postal_code']
base = {'sequence': dict(start=1, step=1), 'integer': dict(min=0, max=100, unique=False), 'float': dict(min=0, max=10, decimals=2), 'boolean': dict(trueProbability=.5),
        'date': dict(min='2000-01-01', max='2024-12-31'), 'enum': dict(values=['a','b "q" c','back\\slash']), 'email': dict(unique=False), 'phone': dict(phoneFormat='national')}
fields = [dict(id=i+1, name=f'f_{t}', type=t, nullable=(t in ('city','float')), nullProbability=0.1 if t in ('city','float') else 0, guard='default', **base.get(t, {})) for i, t in enumerate(types)]
spec = dict(version=1, seed=42, rows=25000, format='csv', csv=dict(nullValue='', formulaGuard=True), table=dict(name='t', fields=fields))
for fmt in ('csv', 'json'):
    spec['format'] = fmt
    r = e.Run(json.dumps(spec)); out = b''
    for s in range(0, 25000, 7000): out += r.next(s, min(7000, 25000 - s))
    print(fmt, len(out), hashlib.sha256(out).hexdigest()[:16]); print(out[:400].decode())
    if fmt == 'json': j = json.loads(out); print(len(j), j[0])
print(e.preview(json.dumps(spec), 2))
