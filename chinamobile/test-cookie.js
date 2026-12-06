const fs = require("fs");
const vm = require("vm");
const path = require("path");

const code = fs.readFileSync(path.join(__dirname, "ChinaMobile.cookie.js"), "utf8");

function sandbox(arg) {
  const s = {
    console,
    JSON, Math, Date, String, Number, Array, Object, RegExp, Error, Promise,
    parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent, Buffer,
    setTimeout, clearTimeout, setInterval,
    __done: [], __writes: [], __notify: [],
  };
  s.globalThis = s;
  s.$argument = arg;
  s.$done = (v) => s.__done.push(v);
  s.$request = {
    url: "https://client.app.coc.10086.cn/biz-orange/LN/uamonekeylogin/autoLogin",
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  };
  s.$persistentStore = {
    read: () => null,
    write: (k, v) => { s.__writes.push([k, v]); return true; },
  };
  s.$prefs = {
    valueForKey: () => null,
    setValueForKey: (v, k) => { s.__writes.push([k, v]); return true; },
  };
  s.$notification = { post: (...a) => s.__notify.push(a) };
  s.$environment = { "surge-version": "5.30.0", "device-model": "iPhone" };
  s.$httpClient = { get: () => {}, post: () => {} };
  return s;
}

let pass = 0, fail = 0;
const ok = (n, c, e) => c ? (pass++, console.log("  ok  " + n)) : (fail++, console.log("  FAIL " + n + (e ? " :: " + e : "")));

// 0：必须立刻放行，且不写任何存储
{
  const s = sandbox("CMCC_Cookie=0");
  vm.createContext(s);
  try { vm.runInContext(code, s, { timeout: 10000 }); } catch (e) { console.log("  [throw]", e.message); }
  ok("CMCC_Cookie=0 立即 $done({})", JSON.stringify(s.__done) === "[{}]", JSON.stringify(s.__done));
  ok("CMCC_Cookie=0 不写存储", s.__writes.length === 0, JSON.stringify(s.__writes).slice(0, 200));
}

// 1：应该进入原脚本（不立即放行）
{
  const s = sandbox("CMCC_Cookie=1");
  vm.createContext(s);
  let threw = null;
  try { vm.runInContext(code, s, { timeout: 10000 }); } catch (e) { threw = e; }
  ok("CMCC_Cookie=1 有执行痕迹", s.__writes.length > 0 || s.__notify.length > 0 || s.__done.length > 0, JSON.stringify({ d: s.__done, w: s.__writes, n: s.__notify, e: threw && threw.message }).slice(0, 400));
}

// 未传参数：默认执行（模块总会传，这里只验证不报错）
{
  const s = sandbox(undefined);
  vm.createContext(s);
  let threw = null;
  try { vm.runInContext(code, s, { timeout: 10000 }); } catch (e) { threw = e; }
  ok("无参数不崩", !threw, threw && threw.message);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
