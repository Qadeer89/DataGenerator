import { startServer } from './server.mjs';
import { launch, save } from './lib.mjs';
const out = {};
for (const tz of ['UTC', 'Asia/Karachi', 'America/Los_Angeles']) {
  const browser = await launch('chrome'); const srv = await startServer({ immutable: true });
  const page = await (await browser.newContext({ timezoneId: tz })).newPage();
  await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
  await page.evaluate(() => window.H.start('/worker.js'));
  const wheelsMan = JSON.parse(await (await fetch(srv.origin + '/runtime/manifest.json')).text());
  await page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [srv.origin + '/runtime/' + wheelsMan.extraWheels.find(x => x.name === 'faker').file], pyFiles: ['/py/s8.py'] });
  const r = JSON.parse(await page.evaluate(() => window.H.call('py', { code: "import sys, json, time\nsys.path.insert(0,'/home/pyodide')\nimport s8\nd = s8.run(); d['tz_name'] = str(time.tzname); d['utc_offset_s'] = -time.timezone\njson.dumps(d)" })));
  out[tz] = { dob_rel: r.date_of_birth_relative_to_today, date_between: r.date_between_fixed_range, tzname: r.tz_name, offset: r.utc_offset_s };
  console.log(tz, JSON.stringify(out[tz])); await browser.close(); await srv.close();
}
save('s8-tz', out);
