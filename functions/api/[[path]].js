const MAX_RECEIPT = 5 * 1024 * 1024;
const MAX_ORIGINAL = 20 * 1024 * 1024;
const SMALL_FILE_LIMIT = 900 * 1024;
const manualDelivery = env => env.DELIVERY_MODE !== 'automatic';
function files(env) {
 if(!manualDelivery(env))return env.FILES;
 return {
  async put(key,bytes,options={}) {if(bytes.byteLength>SMALL_FILE_LIMIT)fail(413,'รูปหลักฐานหรือ QR ต้องไม่เกิน 900 KB');await env.DB.prepare('INSERT INTO rr_small_files(key,mime,size_bytes,data) VALUES (?,?,?,?)').bind(key,options.httpMetadata?.contentType||'image/jpeg',bytes.byteLength,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)).run()},
  async get(key) {const row=await env.DB.prepare('SELECT mime,size_bytes,data FROM rr_small_files WHERE key=?').bind(key).first();return row?{body:new Uint8Array(row.data),size:row.size_bytes,httpMetadata:{contentType:row.mime}}:null},
  async head(key) {return env.DB.prepare('SELECT size_bytes AS size FROM rr_small_files WHERE key=?').bind(key).first()},
  async delete(key) {await env.DB.prepare('DELETE FROM rr_small_files WHERE key=?').bind(key).run()}
 };
}
const encoder = new TextEncoder();
const now = () => Date.now();
const uid = () => crypto.randomUUID();
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
async function hash(value) {
 const bytes = typeof value === 'string' ? encoder.encode(value) : value;
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2,'0')).join('');
}
function randomToken() { return [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2,'0')).join(''); }
async function mac(secret, text) {
 const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
 return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))].map(x => x.toString(16).padStart(2,'0')).join('');
}
function equal(a,b) { if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0; }
function cookie(request, name) { return request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1); }
async function signedCookie(env, role, subject, age) { const payload = role+'.'+subject+'.'+(now()+age*1000);return payload+'.'+await mac(env.SESSION_SECRET,payload); }
async function readSession(request,env,role) {
 const raw=cookie(request,role==='flow'?'__Host-rr_flow':role==='admin'?'__Host-rr_admin':role==='test'?'__Host-rr_test':'__Host-rr_guest');if(!raw)return null;
 const parts=raw.split('.');if(parts.length!==4||parts[0]!==role||!/^\d+$/.test(parts[2])||Number(parts[2])<=now())return null;
 if(!equal(parts[3],await mac(env.SESSION_SECRET,parts.slice(0,3).join('.'))))return null;
 if(role==='admin'&&(!isToken(parts[1])||(await ownerCall('check',{grant:parts[1]})).owner!==true))return null;
 return parts[1];
}
function sessionHeader(role,value,age) { return (role==='flow'?'__Host-rr_flow':role==='admin'?'__Host-rr_admin':role==='test'?'__Host-rr_test':'__Host-rr_guest')+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age; }
function credentialsReady(env) { return typeof env.SESSION_SECRET==='string'&&env.SESSION_SECRET.length>=32; }
function requireSetup(env) { if(!env.DB||(!manualDelivery(env)&&!env.FILES)||!credentialsReady(env))fail(503,'ร้านกำลังตั้งค่าระบบรับเงิน กรุณาลองใหม่ภายหลัง'); }
async function settings(env) { const rows=await env.DB.prepare('SELECT key,value FROM rr_settings WHERE key NOT LIKE \'recover:%\'').all();return Object.fromEntries(rows.results.map(x=>[x.key,x.value])); }
const BOOK='rr-calendar-2570';
const edition='c285f3d13221d433a9b8bfd18c9793c9c4460c1bfd6c9d888fe89de803a7a62b';
const qrTypes=new Map([
 ['8420b815f2816cdccacf4cea0d2b3ff444f9c00b355ff8ce9f213b64143c830b','image/webp'],
 ['6ee1e9bf44eb07ebd1d5b6c75b4b461a964f052de984fb125078e5990711e1d5','image/png']
]);
const partKey=i=>'calendar/'+edition+'/'+i;
const putSetting=(env,key,value)=>env.DB.prepare('INSERT INTO rr_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key,value);
async function inspectStore(env){
 const required={
  rr_products:'id title price_satang ready',rr_orders:'id request_id owner_hash total_satang status receipt_id is_test created_at expires_at rejection_reason',
  rr_order_items:'order_id product_id unit_price_satang original_key title',rr_contacts:'order_id method value',
  rr_receipts:'id order_id object_key sha256 mime size_bytes created_at',
  rr_payments:'order_id receipt_id transaction_ref amount_satang transferred_at approved_at',
  rr_settings:'key value',rr_small_files:'key mime data size_bytes',rr_audit:'id action order_id detail created_at',
  rr_fulfillments:'order_id sent_at note',rr_drive_deliveries:'order_id product_id url created_at',rr_rate_limits:'key hits expires_at'
 };
 for(const [table,fields] of Object.entries(required)){
  const result=await env.DB.prepare('PRAGMA table_info('+table+')').all();
  if(!fields.split(' ').every(k=>result.results.some(c=>c.name===k)))fail(503,'โครงสร้างฐานข้อมูลไม่ตรง '+table);
 }
 for(const [table,col] of [['rr_receipts','sha256'],['rr_payments','transaction_ref']]){
  const indexes=await env.DB.prepare('PRAGMA index_list('+table+')').all();
  let found=false;
  for(const i of indexes.results){
   if(!i.unique||i.partial||!/^[a-zA-Z0-9_]+$/.test(i.name))continue;
   const columns=await env.DB.prepare('PRAGMA index_info('+i.name+')').all();
   if(columns.results.length===1&&columns.results[0].name===col){found=true;break}
  }
  if(!found)fail(503,'ไม่มีตัวตรวจรายการซ้ำ '+col);
 }
}
async function installBook(request,env){
 const bytes=await boundedBody(request,2567210);
 if(!manualDelivery(env)||await hash(bytes)!==edition)fail(400,'ต้องใช้ไฟล์ RuayRuay-Premium-Thai-2570.html ที่ตรวจสอบแล้ว');
 if((await settings(env)).checkout_enabled==='true')fail(409,'ปิดรับคำสั่งซื้อก่อนเปลี่ยนไฟล์');
 await inspectStore(env);
 const writes=[];
 for(let i=0;i<4;i++){
  const chunk=bytes.slice(i*700000,(i+1)*700000);
  writes.push(env.DB.prepare('INSERT INTO rr_small_files(key,mime,size_bytes,data) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data,size_bytes=excluded.size_bytes').bind(partKey(i),'application/octet-stream',chunk.length,chunk.buffer));
 }
 await env.DB.batch(writes);
 await loadBook(env);
 const [r]=await env.DB.batch([env.DB.prepare("UPDATE rr_products SET ready=1 WHERE id=? AND price_satang IN (9900,16800)").bind(BOOK),putSetting(env,'calendar_release',edition)]);
 if(r.meta.changes!==1)fail(409,'ตรวจ SKU และราคาปฏิทินก่อน');
 await audit(env,'calendar_installed',null);
 return json({ok:true});
}
async function loadBook(env){
 const data=new Uint8Array(2567210);
 for(let i=0;i<4;i++){
  const part=await files(env).get(partKey(i));
  if(!part)fail(503,'ยังไม่มีฉบับเต็ม');
  data.set(part.body,i*700000);
 }
 if(await hash(data)!==edition)fail(503,'ตรวจไฟล์ฉบับเต็มไม่ผ่าน');
 return new TextDecoder().decode(data);
}
async function entitled(env,order){
 if(order.status!=='paid'||![9900,16800].includes(order.total_satang)||
 !await env.DB.prepare('SELECT 1 FROM rr_order_items i JOIN rr_payments p ON p.order_id=i.order_id WHERE i.order_id=? AND i.product_id=? AND i.unit_price_satang=? AND p.amount_satang=? AND p.receipt_id=?').bind(order.id,BOOK,order.total_satang,order.total_satang,order.receipt_id).first())fail(403,'ยังไม่มีสิทธิ์เปิดปฏิทิน');
}
async function openBook(env,order,request){
 await entitled(env,order);
 if(order.is_test)await admin(request,env);
 return renderEdition(env,'calendar:'+order.id);
}
async function renderEdition(env,scope){
 const source=await loadBook(env);
 const namespace=await hash(scope);
 const html=source.replace("ids.length===7?'trial':'owner'","ids.length===7?'trial':'"+namespace+"'");
 if(html===source)fail(503,'ไม่พบพื้นที่จัดเก็บเฉพาะผู้ซื้อ');
 return new Response(html.replace('ฉบับเจ้าของ • ยังไม่เปิดขาย','ฉบับพรีเมียม • 365 วัน'),{headers:{'Content-Type':'text/html;charset=UTF-8','X-Robots-Tag':'noindex,nofollow','Cross-Origin-Opener-Policy':'same-origin',
 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'"}});
}
async function issueRecovery(env,order){
 await entitled(env,order);
 if(order.is_test)fail(403,'ไม่สามารถส่งรหัสสำหรับรายการทดสอบ');
 const contact=await env.DB.prepare("SELECT value FROM rr_contacts WHERE order_id=? AND method='email'").bind(order.id).first();
 if(!contact)fail(409,'ไม่พบอีเมลเดิม');
 const code=randomToken().slice(0,24);
 await putSetting(env,'recover:'+order.id,JSON.stringify({digest:await hash(code),until:now()+900000})).run();
 await audit(env,'recovery_issued',order.id);
 return json({email:contact.value,code});
}
async function recover(request,env,headers){
 await limit(request,env,'recovery',5);
 const {id,code}=await bodyJson(request);
 if(typeof id!=='string'||!/^[-a-f0-9]{36}$/.test(id)||typeof code!=='string'||!(/^[a-f0-9]{24}$/).test(code))fail(400,'ตรวจเลขคำสั่งซื้อและรหัสกู้สิทธิ์');
 const key='recover:'+id;
 const owner=await guest(request,env,headers,true);
 const digest=await hash(code);
 const [updated]=await env.DB.batch([
  env.DB.prepare(`UPDATE rr_orders SET owner_hash=? WHERE id=? AND status='paid' AND is_test=0
    AND EXISTS(SELECT 1 FROM rr_settings WHERE key=? AND json_extract(value,'$.digest')=? AND json_extract(value,'$.until')>?)`).bind(owner,id,key,digest,now()),
  env.DB.prepare("DELETE FROM rr_settings WHERE key=? AND json_extract(value,'$.digest')=?").bind(key,digest)
 ]);
 if(!updated.meta.changes)fail(403,'รหัสไม่ถูกต้องหรือหมดอายุ');
 await audit(env,'recovered',id);
 return json({ok:true});
}

async function live(env) { const s=await settings(env);return { enabled:env.LIVE_CHECKOUT_ENABLED==='true'&&s.checkout_enabled==='true'&&s.checkout_release===edition&&await prepared(env,s), settings:s }; }
async function checkoutAvailability(env,request) { const l=await live(env);const isTest=!!(request&&await readSession(request,env,'admin')&&await readSession(request,env,'test'));return {...l,isTest,enabled:l.enabled||isTest&&await prepared(env,l.settings)}; }
async function requireLive(env,request) { const l=await checkoutAvailability(env,request);if(!l.enabled)fail(503,'ร้านยังไม่เปิดรับชำระเงินจริง');return l; }
async function limit(request,env,scope,max=30) {
 const ip=request.headers.get('CF-Connecting-IP')||'local';const bucket=Math.floor(now()/60000);
 const key=scope+':'+await hash(env.SESSION_SECRET+ip)+':'+bucket;
 const row=await env.DB.prepare('INSERT INTO rr_rate_limits(key,hits,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits').bind(key,(bucket+2)*60000).first();
 if(row.hits>max)fail(429,'ทำรายการถี่เกินไป กรุณารอสักครู่');
 // Keep the rate-limit table bounded without deleting active windows.
 await env.DB.prepare('DELETE FROM rr_rate_limits WHERE expires_at < ?').bind(now()).run();
}
async function boundedBody(request,max) {
 const length=Number(request.headers.get('Content-Length'));if(Number.isFinite(length)&&length>max)fail(413,'ไฟล์หรือข้อมูลมีขนาดใหญ่เกินกำหนด');
 if(!request.body)fail(400,'ไม่พบข้อมูล');const reader=request.body.getReader();const chunks=[];let total=0;
 while(true){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();fail(413,'ไฟล์หรือข้อมูลมีขนาดใหญ่เกินกำหนด')}chunks.push(value)}
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}return bytes;
}
async function bodyJson(request) { if(!request.headers.get('Content-Type')?.startsWith('application/json'))fail(415,'กรุณาส่งข้อมูล JSON');try{const value=JSON.parse(new TextDecoder().decode(await boundedBody(request,16384)));if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'ข้อมูลไม่ถูกต้อง');return value}catch(e){if(e instanceof HttpError)throw e;fail(400,'ข้อมูลไม่ถูกต้อง')} }
function imageType(bytes) {
 if(bytes.length>=12&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217)return 'image/jpeg';
 if(bytes.length>=24&&[137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x))return 'image/png';
 fail(415,'รองรับรูป JPG หรือ PNG เท่านั้น');
}
function jpegSize(bytes) {
 let i=2;while(i+8<bytes.length){if(bytes[i++]!==255)continue;while(bytes[i]===255)i++;const marker=bytes[i++];if(marker===217||marker===218)break;if(marker===216||marker===1||(marker>=208&&marker<=215))continue;
 const len=(bytes[i]<<8)+bytes[i+1];if(len<2||i+len>bytes.length)break;
 if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker))return {width:(bytes[i+5]<<8)+bytes[i+6],height:(bytes[i+3]<<8)+bytes[i+4]};i+=len;}return null;
}
async function prepared(env,s){
 return !!(s.payment_recipient?.trim() === 'เจนณรงค์ วัชรสวัสดิ์'&&s.payment_qr_key&&qrTypes.has(s.qr_digest)&&s.calendar_release===edition&&await bookReady(env));
}
const wallpapers=new Map(Object.entries({
  "RR-001": "ต้นไม้ทองคำแห่งโชคลาภ",
  "RR-002": "เจ้าแม่กวนอิมประทานพร",
  "RR-003": "สวนเมเปิลแห่งความสงบ",
  "RR-004": "ช้างมงคลนำโชค",
  "RR-005": "สะพานบุปผาแห่งความสุข",
  "RR-006": "อาชามงคลสามสี",
  "RR-007": "พระพุทธองค์แสงทอง",
  "RR-008": "พระยิ้มทองคำแห่งความมั่งคั่ง",
  "RR-009": "จันทราสีม่วงเหนือสายน้ำ",
  "RR-010": "ปลาคาร์ปทองทะยานทรัพย์",
  "RR-011": "คางคกทองเรียกเงิน",
  "RR-012": "จันทราแห่งโชคลาภ",
  "RR-013": "มังกรเพลิงทอง",
  "RR-014": "มังกรทองทะยานฟ้า",
  "RR-015": "มรกตเรียกทรัพย์",
  "RR-016": "เรือสำเภาทองเรียกทรัพย์",
  "RR-017": "ต้นไม้ทองคำเรียกทรัพย์",
  "RR-018": "พระสังกัจจายน์ทองคำประทานทรัพย์",
  "RR-019": "แสงธรรมเปิดทางชีวิต",
  "RR-020": "คู่ปักษาเคียงฝัน",
  "RR-021": "ครอบครัวช้างแห่งความสุข",
  "RR-022": "มังกรทองไข่มุกแห่งความหวัง",
  "RR-023": "กวางคู่เคียงทางแห่งความหวัง",
  "RR-024": "พยัคฆ์ผู้พิทักษ์ดวงใจ",
  "RR-025": "พุทธบารมีแห่งรุ่งอรุณ",
  "RR-D1-01": "วันอาทิตย์_ครุฑสุริยันแห่งความกล้าหาญ",
  "RR-D1-02": "วันอาทิตย์_ราชสีห์สุริยันแห่งความมั่นใจ",
  "RR-D1-03": "วันอาทิตย์_แสงธรรมสุริยันแห่งความหวัง",
  "RR-D3-01": "วันอังคาร_บัวชมพูแห่งความหวัง",
  "RR-D3-02": "วันอังคาร_แสงใจไม่ยอมแพ้",
  "RR-D3-03": "วันอังคาร_ศรัทธาพาใจเบ่งบาน",
  "RR-D4-01": "วันพุธ_พฤกษามรกตแห่งการเติบโต",
  "RR-D4-02": "วันพุธ_สายน้ำแห่งโอกาส",
  "RR-D4-03": "วันพุธ_นาคามรกตแห่งความมั่นคง",
  "RR-D5-01": "วันพฤหัสบดี_แสงปัญญานำทาง",
  "RR-D5-02": "วันพฤหัสบดี_เส้นทางแห่งปัญญา",
  "RR-D5-03": "วันพฤหัสบดี_รุ่งอรุณแห่งความเพียร",
  "RR-D6-01": "วันศุกร์_ทะเลครามแห่งความสุข",
  "RR-D6-02": "วันศุกร์_ลักษมีบุปผาแห่งความรัก",
  "RR-D6-03": "วันศุกร์_จันทราแห่งรักและความหวัง",
  "RR-D7-01": "วันเสาร์_ผู้พิทักษ์แห่งความกล้าหาญ",
  "RR-D7-02": "วันเสาร์_จันทราแห่งใจมั่นคง",
  "RR-D7-03": "วันเสาร์_นาคาม่วงแห่งความเพียร",
  "RR-D8-01": "พุธกลางคืน_ราหูแห่งการเปลี่ยนผ่าน",
  "RR-D8-02": "พุธกลางคืน_ราหูแห่งสติและการเริ่มใหม่",
  "RR-D8-03": "พุธกลางคืน_พลังใจเหนือเงาราหู"
}));
// Pinned dimensions verified against the private 4K originals. No public storage URLs.
const originals=new Map(Object.entries({
 "RR-001": [
  3610843,
  "58a581b455da2e06bc691dff25ce45743f5cfe9553fdc5ecd0b717f2125f822c"
 ],
 "RR-002": [
  3430379,
  "9fbe271a6d0935d4b63c8cf5e9b9115fe34cd3129f39ccc343d4512598fd70c5"
 ],
 "RR-003": [
  3539649,
  "5401f86fb9f4bfe676b56da1c0b4c23d6bf1c10afb1c09ea6b8e38379cde66ac"
 ],
 "RR-004": [
  3636196,
  "600f24aaa504acd2e009dd4fd426dd7b383db06063b695c8a081ac9cf2f7f86c"
 ],
 "RR-005": [
  3749523,
  "f5dfd68bad8bc1cbf079f113668e7232a738716b9b58ae926c0218c281311524"
 ],
 "RR-006": [
  3577569,
  "fcc49ebf994907df2d2ca2a1b0bae0743f9ac2a949c0354cdd5f2f6e5f116cbe"
 ],
 "RR-007": [
  3607495,
  "3bea918e694fadd96f930cb1a9898ac0f0665d847ff8a3152b1abbeea01f3d23"
 ],
 "RR-008": [
  3486433,
  "c9d0c8a62070357b835aa2758ccb15d357f9b16e810e6b246669eeb64cfce4a1"
 ],
 "RR-009": [
  3480996,
  "45dbcc1a313c090509462b47a384647865e61349fc4b1d798d6d08ffef826173"
 ],
 "RR-010": [
  3660483,
  "482ed5b7702ae9d3e93e2f794877a38107365eb1c1c5112d50c34c9478fa8b05"
 ],
 "RR-011": [
  3648041,
  "46e59572adf032036f782f44aea119241072f36714562bd811f5d2babe230a0f"
 ],
 "RR-012": [
  3485489,
  "84509a32df09f26bb70c8deefaa04aeb142ee30459c15ea83b482d7e03662f0a"
 ],
 "RR-013": [
  3753123,
  "79a1db7c89c0fb5b5a90d94736ac90c0eb5a4b279c1541f6b1ebd7f989429ea5"
 ],
 "RR-014": [
  3430233,
  "05ebc6a1b56c4fc112a6c195810b0c0adfd2ff242e0c628415e3b27cd05972ea"
 ],
 "RR-015": [
  3669367,
  "b3074713d01620975896da96e0f0d26c6ddf57ee70c36f126d6cbfbe8f29216c"
 ],
 "RR-016": [
  2581702,
  "71d495e66a825b9c65fb49584c07fcbeff4cfa456ed695bd1072c902c6205277"
 ],
 "RR-017": [
  3483708,
  "e5e0004ae2b3a906420dd88340f32b752aec90ec6ac710fd7a3083c6125413d7"
 ],
 "RR-018": [
  2433327,
  "96c9af2a675042d2c5ed1cc68667c97d31baba1cc0e5374f28cb712c379b118a"
 ],
 "RR-019": [
  3788471,
  "d65462efede06f318f7cf952f85c4fdfe899cbdfd6932418dfeb08262e492496"
 ],
 "RR-020": [
  3469899,
  "3b3c0522eb9381a186cd4a579211d0d73ebf8702b3961122f6cdfc2486e10e8a"
 ],
 "RR-021": [
  3535422,
  "d171b1404e96329ac23f992c1b920bc4d566d0cb37e736dfd338ca756422a3e8"
 ],
 "RR-022": [
  3550729,
  "59f2cd15154a4788f9192b31f389779ee8cf28d2214bc9713935f2c6e941239b"
 ],
 "RR-023": [
  3443514,
  "a0e10665553c7133e50e33d7acd7e1728ee82d7ba09368bd79233033223c75c1"
 ],
 "RR-024": [
  3588458,
  "8f7cfcee7f69636e52ae0e12c81560f2983c175e5eb1abbf066f28b121bc9c58"
 ],
 "RR-025": [
  3519206,
  "b0c0e7c8e2181d09033ef8ab6b025bc5088a9bfa88d0b7577d3f5faf3eadd401"
 ],
 "RR-D1-01": [
  2688558,
  "c3e802e0775acc0bf3a9c11c5f2025da86d6c91b94546ec082fff8f8aeb4c299"
 ],
 "RR-D1-02": [
  2622507,
  "44fb1252727b47ca869c1faf63990aedf3a0912404153290e8da6918f1c3db06"
 ],
 "RR-D1-03": [
  2869725,
  "0a2041b5ed71aa13af4c8567535cfa5a5c7c9306b2c01c875e68d943204dece2"
 ],
 "RR-D3-01": [
  3678762,
  "526444708bb9ba9a7bdf2cde1c25508234fe686ae5997ecab299e5d0535bd2e8"
 ],
 "RR-D3-02": [
  2878747,
  "222e511217f5f470e74bf219753399f3d4978fe1ae5ceda37f08ee05210db027"
 ],
 "RR-D3-03": [
  2390612,
  "9b9db26ca263a301ea75194146c27a4bc5c459f063e70c596251d3f532b43850"
 ],
 "RR-D4-01": [
  2677408,
  "23ba9c44d6794215a598c41824af4f5ade5097fed0abfdbe2e57fcaaaf08070d"
 ],
 "RR-D4-02": [
  2733788,
  "9ac4d9bd7848a26ec171141d3c2c1dbfcb97ea3495ffff19fb3065f82d5aa711"
 ],
 "RR-D4-03": [
  3045722,
  "cdeac194127c869e6326bfc5ad556c35d50aee494853397995475d3d15ec9ef5"
 ],
 "RR-D5-01": [
  2732175,
  "1e93ac67c83986e233c07fe93572681e38969ed1c3d6efeda2719b773fb0aa13"
 ],
 "RR-D5-02": [
  2944141,
  "7d378cf3909e43f68249663f0e6bbdbe048dc9fee8a3e0114c2ad3eb72f786d8"
 ],
 "RR-D5-03": [
  3759307,
  "5c7d8d700e3aeea2411e9fa67e611e80636d6d0532b56a4e17b0717a506527dd"
 ],
 "RR-D6-01": [
  2540254,
  "9ea7234cdc970f06485f192f9ba25bedc8b2c8d21757703cddb8a8a777b327df"
 ],
 "RR-D6-02": [
  3610110,
  "41b9183f2374cf175603febcf16b6e70d1ce18e1e979ecf9ccf272380d6b858e"
 ],
 "RR-D6-03": [
  3916527,
  "e819a89ed68bb88068610125515cd555816c8d74ee258895b80bb88e60a1fb99"
 ],
 "RR-D7-01": [
  2865293,
  "c6052d2614473ee4d38e33fbd219e4e33371fbd13b9825f0f3c6c159be68c1f0"
 ],
 "RR-D7-02": [
  2667842,
  "bbc1f20c19988e45df7bc34990198c88437204642abbb462ca6a1defe487399f"
 ],
 "RR-D7-03": [
  3552212,
  "2e850390bf0e3f4cad1a79881666b924ffd02e63ab5ebf6baac706a6583e5083"
 ],
 "RR-D8-01": [
  3862450,
  "14637bc1476e85d791935d9345a668c91997e6092fad3bf6eb7d8a17b57e8ad9"
 ],
 "RR-D8-02": [
  2511600,
  "76d1cb6f007d424c6b2d1a57d06e7e45973f8e7eaf177b24ba7cbee6fd6378e9"
 ],
 "RR-D8-03": [
  2951577,
  "609e62a5883cf59994f86442d16951924d3dac7eee06c012b8d37710019cc0d6"
 ]
}));
const wallPart=(id,i)=>'wall4k/'+id+'/'+i;
const installed=(cfg,id)=>originals.has(id)&&cfg['jpg:'+id]===originals.get(id)[1];
async function loadWall(env,id){
 const [size,digest]=originals.get(id),data=new Uint8Array(size);
 for(let n=0;n<size;n+=700000){
  const chunk=await files(env).get(wallPart(id,n/700000));
  if(!chunk||chunk.body.length!==Math.min(size-n,700000))fail(503,'ไฟล์ไม่ครบ กรุณาติดต่อร้าน');
  data.set(chunk.body,n);
 }
 if(await hash(data)!==digest)fail(503,'ตรวจไฟล์ไม่ผ่าน กรุณาติดต่อร้าน');
 return data;
}
async function saveWall(env,request,id){
 const [size,digest]=originals.get(id),data=await boundedBody(request,size);
 if(data.length!==size||await hash(data)!==digest)fail(400,'ไฟล์ไม่ตรงต้นฉบับ '+id);
 const writes=[];
 for(let n=0;n<size;n+=700000){
  const chunk=data.slice(n,n+700000);
  writes.push(env.DB.prepare('INSERT INTO rr_small_files(key,mime,size_bytes,data) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data,size_bytes=excluded.size_bytes').bind(wallPart(id,n/700000),'application/octet-stream',chunk.length,chunk.buffer));
 }
 await env.DB.batch(writes);
 await loadWall(env,id);
 await putSetting(env,'jpg:'+id,digest).run();
 return json({ok:true,id});
}
async function availableWalls(env,s){
 if(!manualDelivery(env)||![...wallpapers.keys()].some(id=>s['wall:'+id]==='on'))return [];
 const rows=await env.DB.prepare('SELECT id FROM rr_products WHERE price_satang=900').all();
 return rows.results.map(p=>p.id).filter(id=>wallpapers.has(id)&&s['wall:'+id]==='on');
}
async function bookReady(env){return manualDelivery(env)&&!!await env.DB.prepare("SELECT id FROM rr_products WHERE id=? AND price_satang IN (9900,16800) AND ready=1").bind('rr-calendar-2570').first()}
function validId(id) { return id==='rr-calendar-2570'|| /^RR-(?:\d{3}|D[1-8]-\d{2})$/.test(id); }
async function audit(env,action,orderId,detail='') { return env.DB.prepare('INSERT INTO rr_audit(id,action,order_id,detail,created_at) VALUES (?,?,?,?,?)').bind(uid(),action,orderId,detail,now()).run(); }
async function guest(request,env,responseHeaders,create=false) {
 let subject=await readSession(request,env,'guest');if(!subject&&create){subject=randomToken();responseHeaders.push(sessionHeader('guest',await signedCookie(env,'guest',subject,30*86400),30*86400))}
 if(!subject)fail(401,'กรุณาใช้เบราว์เซอร์เดียวกับที่สั่งซื้อ');return hash(subject);
}
async function admin(request,env) { if(!await readSession(request,env,'admin'))fail(401,'กรุณาเข้าสู่ระบบผู้ดูแล'); }
async function ownedOrder(request,env,id,headers) { const owner=await guest(request,env,headers);const order=await env.DB.prepare('SELECT * FROM rr_orders WHERE id=? AND owner_hash=?').bind(id,owner).first();if(!order)fail(404,'ไม่พบคำสั่งซื้อ');return order; }
function safeOrder(order,items) { return {id:order.id,isTest:!!order.is_test,totalSatang:order.total_satang,status:order.status,createdAt:order.created_at,expiresAt:order.expires_at,hasReceipt:!!order.receipt_id,rejectionReason:order.rejection_reason||'',items:items.map(x=>({id:x.product_id,title:x.title,priceSatang:x.unit_price_satang}))}; }
async function orderView(env,order,items) {
 const result=safeOrder(order,items);result.deliveryMode=items.every(x=>x.original_key==='manual')?'manual':'automatic';
 if(result.deliveryMode==='manual'){result.contact=await env.DB.prepare('SELECT method,value FROM rr_contacts WHERE order_id=?').bind(order.id).first();result.fulfillment=await env.DB.prepare('SELECT sent_at AS sentAt,note FROM rr_fulfillments WHERE order_id=?').bind(order.id).first()}
 if(result.deliveryMode==='manual'&&order.status==='paid')result.driveLinks=(await env.DB.prepare('SELECT product_id AS productId,url FROM rr_drive_deliveries WHERE order_id=? ORDER BY product_id').bind(order.id).all()).results;
 if(order.status==='paid'&&manualDelivery(env)&&items.length&&items.every(i=>originals.has(i.product_id))){
  const cfg=await settings(env);
  result.autoWall=items.every(i=>installed(cfg,i.product_id));
 }
 return result;
}
function contactDetails(b) {
 const c=b.contact;if(!c||!['email','line'].includes(c.method)||typeof c.value!=='string')fail(400,'กรุณาระบุอีเมลหรือ LINE ID สำหรับรับไฟล์');
 const value=c.value.trim();if(value.length>254||/[\r\n\x00-\x1f]/.test(value)||(c.method==='email'?!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value):!/^@?[A-Za-z0-9._-]{3,100}$/.test(value)))fail(400,'กรุณาตรวจอีเมลหรือ LINE ID ให้ถูกต้อง');return {method:c.method,value};
}
async function orderItems(env,id) { return (await env.DB.prepare('SELECT * FROM rr_order_items WHERE order_id=? ORDER BY product_id').bind(id).all()).results; }
async function fileResponse(env,key,downloadName) {
 const object=await files(env).get(key);if(!object)fail(404,'ไม่พบไฟล์ กรุณาติดต่อร้าน');
 return new Response(object.body,{headers:{'Content-Type':object.httpMetadata?.contentType||'application/octet-stream','Content-Disposition':(downloadName?'attachment; filename="'+downloadName+'"':'inline'),'Content-Length':String(object.size)}});
}
const hkOrigin='https://huakathi.com',rrOrigin='https://ruayruay.huakathi.com';
const isToken=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
async function ownerCall(action,data){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),12000);
 let r;
 try{
  r=await fetch(hkOrigin+'/api/rr-owner/'+action,{method:'POST',redirect:'manual',signal:controller.signal,
  headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 }catch{fail(503,'เชื่อมต่อหัวกะทิไม่สำเร็จ โปรดแจ้งร้าน (SSO-TRANSPORT)')}
 finally{clearTimeout(timer)}
 if(r.status===403)return {};
 if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))fail(503,'ติดต่อระบบหัวกะทิไม่ได้');
 return r.json();
}
async function ownerFlow(request,env,headers,path){
 requireSetup(env);
 const url=new URL(request.url),origin=request.headers.get('Origin');
 if(url.origin!==rrOrigin||request.method!=='POST')fail(403,'กรุณาเริ่มจากหลังร้านรวยรวย');
 if(path==='owner-start'&&origin===rrOrigin){
  await limit(request,env,'owner',10);
  const verifier=randomToken();
  headers.push(sessionHeader('flow',await signedCookie(env,'flow',verifier,180),180));
  return json({challenge:await hash(verifier)});
 }
 if(path==='owner-return'&&origin===hkOrigin){
  const verifier=await readSession(request,env,'flow');
  headers.push(sessionHeader('flow','',0));
  if(!isToken(verifier))fail(403,'คำขอหมดอายุ โปรดกลับไปเข้าสู่ระบบใหม่');
  const code=new URLSearchParams(new TextDecoder().decode(await boundedBody(request,512))).get('code');
  if(!isToken(code))fail(403,'รหัสไม่ถูกต้อง');
  const {grant}=await ownerCall('exchange',{code,verifier});
  if(!isToken(grant))fail(403,'ไม่สามารถยืนยันสิทธิ์เจ้าของร้าน');
  try{await audit(env,'owner_login',null)}catch{fail(503,'บันทึกการเข้าระบบไม่สำเร็จ (SSO-AUDIT)')}
  headers.push(sessionHeader('test','',0),sessionHeader('admin',await signedCookie(env,'admin',grant,7200),7200));
  return new Response(null,{status:303,headers:{Location:rrOrigin+'/admin'}});
 }
 fail(403,'กรุณาเริ่มจากหลังร้านรวยรวย');
}

async function dispatch(request,env,headers) {
 const url=new URL(request.url);const path=url.pathname.replace(/^\/api\/?/,'').replace(/\/$/,'');const method=request.method;
 if(path==='owner-start'||path==='owner-return')return ownerFlow(request,env,headers,path);
 if(!['GET','POST','PUT'].includes(method))fail(405,'ไม่รองรับวิธีเรียกนี้');
 if(method!=='GET'&&request.headers.get('Origin')!==url.origin)fail(403,'กรุณาทำรายการจากเว็บไซต์ร้านเท่านั้น');
 if(path==='config'&&method==='GET') {
  if(!env.DB||(!manualDelivery(env)&&!env.FILES)||!credentialsReady(env))return json({enabled:false,mode:'setup',deliveryMode:manualDelivery(env)?'manual':'automatic',message:'ร้านยังไม่เปิดรับชำระเงินจริง'});
  try{const l=await checkoutAvailability(env,request);return json({autoWallIds:[...originals.keys()].filter(id=>installed(l.settings,id)),calendarPriceSatang:(await env.DB.prepare('SELECT price_satang FROM rr_products WHERE id=?').bind(BOOK).first())?.price_satang,wallpaperIds:l.enabled?await availableWalls(env,l.settings):[],calendarReady:l.enabled&&await bookReady(env),enabled:l.enabled,deliveryMode:manualDelivery(env)?'manual':'automatic',mode:l.isTest?'owner-test':l.enabled?'manual':'closed',recipient:l.enabled?l.settings.payment_recipient:undefined,message:l.isTest?'ทดสอบส่วนตัวของเจ้าของร้าน ยังไม่เปิดขายต่อสาธารณะ':l.enabled?'ร้านตรวจเงินเข้าด้วยตนเองก่อนส่งไฟล์':'ร้านยังไม่เปิดรับชำระเงินจริง'})}catch{return json({enabled:false,mode:'setup',deliveryMode:manualDelivery(env)?'manual':'automatic',message:'ร้านกำลังเตรียมระบบรับเงิน'})}
 }
 requireSetup(env);
 if(path==='admin/logout'&&method==='POST'){
  headers.push(sessionHeader('admin','',0),sessionHeader('test','',0),sessionHeader('flow','',0));
  const grant=await readSession(request,env,'admin');
  if(grant)await ownerCall('revoke',{grant});
  return json({ok:true});
 }
 if(path==='recover'&&method==='POST')return recover(request,env,headers);
 if(path.startsWith('admin/')) {
  await admin(request,env);await limit(request,env,'admin',120);
  if(path==='admin/calendar'&&method==='GET'){
   const cfg=await settings(env);
   if(!await prepared(env,cfg))fail(409,'สินค้าไม่พร้อม');
   const qr=await files(env).get(cfg.payment_qr_key);
   if(!qr||await hash(qr.body)!==cfg.qr_digest)fail(409,'ตรวจ QR ไม่ผ่าน');
   return renderEdition(env,'calendar:owner-preview');
  }
  if(path==='admin/calendar'&&method==='PUT')return installBook(request,env);
  if(path==='admin/test-checkout'&&method==='POST'){const b=await bodyJson(request);headers.push(sessionHeader('test',b.enabled?await signedCookie(env,'test','owner',1800):'',b.enabled?1800:0));return json({ok:true})}
  const wallUpload=path.match(/^admin\/wall4k\/([A-Z0-9-]+)$/);
  if(wallUpload&&method==='POST'&&manualDelivery(env)&&originals.has(wallUpload[1]))return saveWall(env,request,wallUpload[1]);
  if(path==='admin/launch168'&&method==='POST'){
   const b=await bodyJson(request),l=await live(env);
   if(!l.enabled||!manualDelivery(env)||b.confirmedCount!==46||wallpapers.size!==46||b.priceSatang!==16800||l.settings.launch168)fail(409,'ตรวจสถานะร้านและการเปิดขาย');
   const rows=(await env.DB.prepare('SELECT id,price_satang FROM rr_products').all()).results;
   if(rows.some(p=>wallpapers.has(p.id)&&p.price_satang!==900))fail(409,'ราคาวอลเปเปอร์ไม่ตรง 9 บาท');
   const data=JSON.stringify([...wallpapers]);
   await env.DB.batch([
    env.DB.prepare("INSERT INTO rr_settings(key,value) VALUES ('launch168','done')"),
    env.DB.prepare("INSERT OR IGNORE INTO rr_products(id,title,price_satang) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),900 FROM json_each(?)").bind(data),
    env.DB.prepare("INSERT INTO rr_settings(key,value) SELECT 'wall:'||json_extract(value,'$[0]'),'on' FROM json_each(?) WHERE 1 ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(data),
    env.DB.prepare('UPDATE rr_products SET price_satang=16800 WHERE id=? AND price_satang=9900 AND ready=1').bind(BOOK),
    env.DB.prepare("INSERT INTO rr_audit(id,action,order_id,detail,created_at) VALUES (?,'launch168',NULL,?,?)").bind(uid(),JSON.stringify({previous:rows.filter(p=>p.id===BOOK||wallpapers.has(p.id)),enabled:await availableWalls(env,l.settings)}),now())
   ]);
   return json({ok:true});
  }
  if(path==='admin/wallpapers'&&method==='POST'){
   const {id,enabled,originalVerified}=await bodyJson(request);
   if(!manualDelivery(env)||!wallpapers.has(id)||typeof enabled!=='boolean'||(enabled&&originalVerified!==true))fail(400,'กรุณาตรวจไฟล์ต้นฉบับก่อนเปิดขาย');
   const row=await env.DB.prepare('SELECT price_satang FROM rr_products WHERE id=?').bind(id).first();
   if(enabled&&row&&row.price_satang!==900)fail(409,'ราคาสินค้าไม่ตรง 9 บาท');
   await env.DB.batch([
    ...(enabled?[env.DB.prepare('INSERT OR IGNORE INTO rr_products(id,title,price_satang) VALUES(?,?,900)').bind(id,wallpapers.get(id))]:[]),
    putSetting(env,'wall:'+id,enabled?'on':'off'),
    env.DB.prepare('INSERT INTO rr_audit(id,action,order_id,detail,created_at) VALUES (?,?,NULL,?,?)').bind(uid(),enabled?'wall_enabled':'wall_disabled',id,now())
   ]);
   return json({ok:true});
  }
  if(path==='admin/status'&&method==='GET') {const l=await live(env);const rows=await env.DB.prepare('SELECT id,title,price_satang,ready FROM rr_products ORDER BY id').all();return json({enabled:l.enabled,deliveryMode:manualDelivery(env)?'manual':'automatic',environmentAllowsLive:env.LIVE_CHECKOUT_ENABLED==='true',prepared:await prepared(env,l.settings),hasQr:!!l.settings.payment_qr_key,recipient:l.settings.payment_recipient,installedIds:[...originals.keys()].filter(id=>installed(l.settings,id)),launched168:!!l.settings.launch168,wallpapers:[...wallpapers].map(([id,title])=>({id,title,enabled:l.settings["wall:"+id]==="on"})),products:rows.results})}
  if(path==='admin/orders'&&method==='GET') {
   const status=url.searchParams.get('status')||'review';if(!['review','pending','paid','rejected','refunded'].includes(status))fail(400,'สถานะไม่ถูกต้อง');
   const rows=await env.DB.prepare('SELECT o.id,o.total_satang,o.status,o.created_at,o.receipt_id,o.is_test,f.sent_at FROM rr_orders o LEFT JOIN rr_fulfillments f ON f.order_id=o.id WHERE o.status=? ORDER BY o.created_at DESC LIMIT 100').bind(status).all();return json({orders:rows.results});
  }
  if(path==='admin/payment-qr'&&method==='PUT') {
   const bytes=await boundedBody(request,SMALL_FILE_LIMIT);
   const digest=await hash(bytes),mime=qrTypes.get(digest);
   if(!mime||!manualDelivery(env))fail(400,'เลือกภาพพร้อมเพย์ต้นฉบับของเจ้าของร้านเท่านั้น');
   if((await settings(env)).checkout_enabled==='true')fail(409,'ปิดรับคำสั่งซื้อก่อนแก้ QR');
   await inspectStore(env);
   const key='payment-qr/'+uid();
   await files(env).put(key,bytes,{httpMetadata:{contentType:mime}});
   await env.DB.batch([putSetting(env,'payment_qr_key',key),putSetting(env,'qr_digest',digest),putSetting(env,'checkout_release','')]);
   await audit(env,'qr_uploaded',null);return json({ok:true});
  }
  if(path==='admin/payment-qr'&&method==='GET'){const s=await settings(env);if(!s.payment_qr_key)fail(404,'ยังไม่มี QR');return fileResponse(env,s.payment_qr_key)}
  const original=path.match(/^admin\/products\/([^/]+)\/original$/);
  if(original&&method==='PUT') {
   if(manualDelivery(env))fail(409,'โหมดส่งเอง เก็บต้นฉบับใน Drive เดิม ไม่ต้องอัปโหลดที่นี่');
   const id=original[1];if(!validId(id))fail(400,'รหัสสินค้าไม่ถูกต้อง');const p=await env.DB.prepare('SELECT id FROM rr_products WHERE id=?').bind(id).first();if(!p)fail(404,'ไม่พบสินค้า');
   const bytes=await boundedBody(request,MAX_ORIGINAL);if(imageType(bytes)!=='image/jpeg')fail(415,'ต้นฉบับชุดนี้ต้องเป็น JPG');const size=jpegSize(bytes);if(size?.width!==2160||size?.height!==3840)fail(400,'ต้นฉบับต้องมีขนาด 2160×3840 พิกเซล');
   const key='originals/'+id+'/'+uid()+'.jpg';await env.FILES.put(key,bytes,{httpMetadata:{contentType:'image/jpeg'}});
   await env.DB.prepare('UPDATE rr_products SET original_key=?,original_sha256=?,ready=1 WHERE id=?').bind(key,await hash(bytes),id).run();await audit(env,'original_uploaded',null,id);return json({ok:true,id});
  }
  if(path==='admin/settings'&&method==='POST') {
   const b=await bodyJson(request);if(typeof b.enabled!=='boolean')fail(400,'สถานะไม่ถูกต้อง');const s=await settings(env);
   if(b.enabled){
    if(env.LIVE_CHECKOUT_ENABLED!=='true'||!await prepared(env,s)||b.qrRecipientVerified!==true||b.fulfillmentTested!==true||b.recipient!==s.payment_recipient)fail(409,'ตรวจชื่อผู้รับ QR และทดสอบส่งมอบฉบับเลขไทยก่อนเปิด');
    await inspectStore(env);
    await loadBook(env);
    const qr=await files(env).get(s.payment_qr_key);
    if(!qr||await hash(qr.body)!==s.qr_digest)fail(409,'ตรวจ QR ไม่ผ่าน');
   }
   await env.DB.batch([putSetting(env,'checkout_release',b.enabled?edition:''),putSetting(env,'checkout_enabled',String(b.enabled))]);
   headers.push(sessionHeader('test','',0));
   await audit(env,'checkout_'+(b.enabled?'enabled':'disabled'),null);return json({ok:true,enabled:b.enabled});
  }
  const match=path.match(/^admin\/orders\/([a-f0-9-]+)(?:\/(receipt|approve|reject|refund|fulfill|drive-links|recovery))?$/);
  if(match) {
   const [,id,action]=match;const order=await env.DB.prepare('SELECT * FROM rr_orders WHERE id=?').bind(id).first();if(!order)fail(404,'ไม่พบคำสั่งซื้อ');
   if(!action&&method==='GET'){const payment=await env.DB.prepare('SELECT transaction_ref,amount_satang,transferred_at,approved_at FROM rr_payments WHERE order_id=?').bind(id).first();return json({...await orderView(env,order,await orderItems(env,id)),receiptId:order.receipt_id,payment})}
   if(action==='recovery'&&method==='POST')return issueRecovery(env,order);
   if((action==='drive-links'||action==='fulfill')&&(await orderItems(env,id)).some(i=>i.product_id===BOOK))fail(409,'ปฏิทินเปิดผ่านบัญชีคำสั่งซื้อเท่านั้น');
   if(action==='drive-links'&&method==='POST') {
    if(order.status!=='paid')fail(409,'ยืนยันเงินเข้าก่อนเปิดลิงก์ดาวน์โหลด');
    const b=await bodyJson(request),items=await orderItems(env,id);
    if(!items.every(x=>x.original_key==='manual'))fail(409,'รายการนี้ไม่ใช่การส่งจาก Drive');
    const contact=await env.DB.prepare('SELECT method,value FROM rr_contacts WHERE order_id=?').bind(id).first();
    if(!contact||contact.method!=='email')fail(409,'การแชร์ Drive แบบจำกัดสิทธิ์ต้องใช้อีเมลลูกค้า');
    if(b.recipientEmail!==contact.value||b.restrictedSharingConfirmed!==true)fail(400,'ยืนยันแชร์เฉพาะไฟล์ให้ตรงอีเมลลูกค้า ห้ามแชร์โฟลเดอร์รวม');
    if(!Array.isArray(b.links)||b.links.length!==items.length)fail(400,'ต้องระบุลิงก์ครบเฉพาะภาพที่ซื้อ');
    const seen=new Set(),files=new Set(),links=[];
    for(const link of b.links){
     if(!link||typeof link.productId!=='string'||seen.has(link.productId)||!items.some(x=>x.product_id===link.productId))fail(400,'รหัสภาพซ้ำหรือไม่อยู่ในคำสั่งซื้อ');
     let u;try{u=new URL(link.url)}catch{fail(400,'ลิงก์ Google Drive ไม่ถูกต้อง')}
     const m=u.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,200})(?:\/(?:view|preview))?\/?$/);
     if(u.protocol!=='https:'||u.hostname!=='drive.google.com'||u.port||u.username||u.password||!m)fail(400,'ใช้ลิงก์รายไฟล์ https://drive.google.com/file/d/.../view เท่านั้น');
     if(files.has(m[1]))fail(400,'แต่ละภาพต้องใช้ไฟล์ต้นฉบับคนละไฟล์');
     const resourceKey=u.searchParams.get('resourcekey');if(resourceKey&&!/^[A-Za-z0-9_-]{1,200}$/.test(resourceKey))fail(400,'resourcekey ไม่ถูกต้อง');
     const url='https://drive.google.com/file/d/'+m[1]+'/view'+(resourceKey?'?resourcekey='+resourceKey:'');seen.add(link.productId);files.add(m[1]);links.push({productId:link.productId,url});
    }
    await env.DB.batch([...links.map(l=>env.DB.prepare('INSERT INTO rr_drive_deliveries(order_id,product_id,url,created_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM rr_orders WHERE id=? AND status=?) ON CONFLICT(order_id,product_id) DO UPDATE SET url=excluded.url,created_at=excluded.created_at').bind(id,l.productId,l.url,now(),id,'paid')),env.DB.prepare('INSERT INTO rr_audit(id,action,order_id,detail,created_at) VALUES (?,?,?,?,?)').bind(uid(),'drive_links_published',id,'owner confirmed restricted sharing to order email',now())]);
    return json({ok:true,count:links.length});
   }
   if(action==='fulfill'&&method==='POST') {
    const b=await bodyJson(request);if(order.status!=='paid')fail(409,'ต้องตรวจเงินเข้าก่อนบันทึกส่งไฟล์');if(b.sentConfirmed!==true||typeof b.note!=='string'||b.note.trim().length<3||b.note.length>300)fail(400,'ระบุช่องทางส่งและยืนยันว่าได้ส่งไฟล์แล้ว');
    const contact=await env.DB.prepare('SELECT method,value FROM rr_contacts WHERE order_id=?').bind(id).first();if(!contact)fail(409,'รายการนี้ไม่ใช่การส่งเอง');
    await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO rr_fulfillments(order_id,sent_at,note) SELECT id,?,? FROM rr_orders WHERE id=? AND status=?').bind(now(),b.note.trim(),id,'paid'),env.DB.prepare('INSERT INTO rr_audit(id,action,order_id,detail,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM rr_fulfillments WHERE order_id=?)').bind(uid(),'manual_delivery_recorded',id,'owner confirms file sent',now(),id)]);
    const sent=await env.DB.prepare('SELECT sent_at AS sentAt,note FROM rr_fulfillments WHERE order_id=?').bind(id).first();if(!sent)fail(409,'สถานะรายการเปลี่ยนแล้ว');return json({ok:true,fulfillment:sent});
   }
   if(action==='receipt'&&method==='GET'){const receipt=await env.DB.prepare('SELECT object_key FROM rr_receipts WHERE id=? AND order_id=?').bind(order.receipt_id,id).first();if(!receipt)fail(404,'ยังไม่มีหลักฐาน');return fileResponse(env,receipt.object_key)}
   if(action==='approve'&&method==='POST') {
    const b=await bodyJson(request);const ref=typeof b.transactionRef==='string'?b.transactionRef.trim().replace(/\s/g,'').toUpperCase():'';
    if(!/^[A-Z0-9._-]{4,120}$/.test(ref)||b.bankConfirmed!==true||b.recipientConfirmed!==true||b.amountSatang!==order.total_satang)fail(400,'ต้องยืนยันยอด ผู้รับ และเงินเข้าจริง พร้อมเลขอ้างอิงธุรกรรม');
    if(!Number.isSafeInteger(b.transferredAt)||b.transferredAt<order.created_at-300000||b.transferredAt>now()+300000)fail(400,'เวลารับเงินไม่ถูกต้อง');
    if(order.status==='paid'){const p=await env.DB.prepare('SELECT transaction_ref FROM rr_payments WHERE order_id=?').bind(id).first();if(p?.transaction_ref===ref)return json({ok:true,status:'paid'});fail(409,'รายการนี้ยืนยันแล้ว')}
    if(order.status!=='review'||b.receiptId!==order.receipt_id)fail(409,'หลักฐานหรือสถานะเปลี่ยนแล้ว กรุณาเปิดรายการใหม่');
    try{const results=await env.DB.batch([
     env.DB.prepare('INSERT INTO rr_payments(order_id,receipt_id,transaction_ref,amount_satang,transferred_at,approved_at) SELECT id,receipt_id,?,?,?,? FROM rr_orders WHERE id=? AND status=? AND receipt_id=?').bind(ref,b.amountSatang,b.transferredAt,now(),id,'review',b.receiptId),
     env.DB.prepare('UPDATE rr_orders SET status=? WHERE id=? AND status=? AND receipt_id=? AND EXISTS (SELECT 1 FROM rr_payments WHERE order_id=? AND transaction_ref=?)').bind('paid',id,'review',b.receiptId,id,ref),
     env.DB.prepare('INSERT INTO rr_audit(id,action,order_id,detail,created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM rr_payments WHERE order_id=? AND transaction_ref=?)').bind(uid(),'payment_approved',id,'bank balance checked by owner',now(),id,ref)
    ]);if(results[0].meta.changes!==1||results[1].meta.changes!==1)fail(409,'รายการเปลี่ยนแล้ว กรุณาตรวจสอบใหม่')}catch(e){if(e instanceof HttpError)throw e;fail(409,'เลขอ้างอิงถูกใช้แล้ว หรือรายการถูกยืนยันพร้อมกัน')}
    return json({ok:true,status:'paid'});
   }
   if(action==='reject'&&method==='POST') {
    const b=await bodyJson(request);if(typeof b.reason!=='string'||b.reason.trim().length<3||b.reason.length>300)fail(400,'กรุณาระบุเหตุผล');
    const r=await env.DB.prepare('UPDATE rr_orders SET status=?,rejection_reason=? WHERE id=? AND status=? AND receipt_id=?').bind('rejected',b.reason.trim(),id,'review',b.receiptId).run();if(!r.meta.changes)fail(409,'รายการเปลี่ยนแล้ว');await audit(env,'payment_rejected',id);return json({ok:true});
   }
   if(action==='refund'&&method==='POST') {
    const b=await bodyJson(request);if(b.refundCompleted!==true)fail(400,'ยืนยันหลังคืนเงินผ่านธนาคารแล้วเท่านั้น');const r=await env.DB.prepare('UPDATE rr_orders SET status=? WHERE id=? AND status=?').bind('refunded',id,'paid').run();if(!r.meta.changes)fail(409,'สถานะไม่รองรับ');await audit(env,'refund_recorded',id);return json({ok:true});
   }
  }
  fail(404,'ไม่พบรายการ');
 }
 if(path==='orders'&&method==='POST') {
  const availability=await requireLive(env,request);await limit(request,env,'new-order',12);const owner=await guest(request,env,headers,true);const b=await bodyJson(request);
  if(!Array.isArray(b.productIds)||!b.productIds.length||b.productIds.length>wallpapers.size||new Set(b.productIds).size!==b.productIds.length)fail(400,'ตรวจสอบรายการสินค้า');
  const calendar=b.productIds.includes(BOOK);
  if(calendar&&b.productIds.length!==1)fail(400,'แยกสั่งปฏิทินและวอลเปเปอร์');
  if(!calendar&&(!manualDelivery(env)||b.productIds.some(id=>!wallpapers.has(id)||availability.settings['wall:'+id]!=='on')))fail(400,'บางภาพยังไม่เปิดขาย');
  if(typeof b.requestId!=='string'||!/^[-a-f0-9]{36}$/.test(b.requestId))fail(400,'รหัสคำขอไม่ถูกต้อง');
  if((calendar&&!await bookReady(env))||b.contact?.method!=='email')fail(409,'กรุณาตรวจสินค้าและใช้อีเมลสำหรับรับสินค้า');
  const contact=contactDetails(b);
  const ids=[...new Set(b.productIds)].sort();const previous=await env.DB.prepare('SELECT * FROM rr_orders WHERE owner_hash=? AND request_id=?').bind(owner,b.requestId).first();
  if(previous){const its=await orderItems(env,previous.id);if(JSON.stringify(its.map(x=>x.product_id))!==JSON.stringify(ids))fail(409,'คำขอเดิมมีสินค้าไม่ตรงกัน');const view=await orderView(env,previous,its);if(contact&&JSON.stringify(contact)!==JSON.stringify(view.contact))fail(409,'ช่องทางรับไฟล์ต่างจากรายการเดิม กรุณาสร้างรายการใหม่');return json(view)}
  const products=(await env.DB.prepare('SELECT * FROM rr_products WHERE '+(manualDelivery(env)?'':'ready=1 AND original_key IS NOT NULL AND ')+'id IN ('+ids.map(()=>'?').join(',')+') ORDER BY id').bind(...ids).all()).results;
  if(!calendar&&products.some(p=>p.price_satang!==900))fail(409,"ราคาวอลเปเปอร์ไม่ตรง 9 บาท");
  if(products.some(p=>p.id==='rr-calendar-2570'&&(!p.ready||![9900,16800].includes(p.price_satang))))fail(409,'กรุณาตรวจสอบราคาปฏิทิน');if(products.length!==ids.length)fail(409,'บางภาพยังไม่พร้อมส่ง กรุณาเลือกภาพอื่น');
  if(!manualDelivery(env))for(const p of products)if(!await env.FILES.head(p.original_key))fail(503,'ไฟล์สินค้าบางภาพยังไม่พร้อม กรุณาลองใหม่ภายหลัง');
  if(calendar&&(b.quotedSatang??9900)!==products[0].price_satang)fail(409,'ราคาปฏิทินเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่และตรวจยอดก่อนสั่งซื้อ');
  const id=uid(),time=now(),total=products.reduce((sum,p)=>sum+p.price_satang,0);const order={id,owner_hash:owner,total_satang:total,status:'pending',created_at:time,expires_at:time+86400000,is_test:availability.isTest?1:0};
  try{await env.DB.batch([env.DB.prepare('INSERT INTO rr_orders(id,owner_hash,request_id,total_satang,status,created_at,expires_at,is_test) VALUES (?,?,?,?,?,?,?,?)').bind(id,owner,b.requestId,total,'pending',time,order.expires_at,order.is_test),...products.map(p=>env.DB.prepare('INSERT INTO rr_order_items(order_id,product_id,title,unit_price_satang,original_key) VALUES (?,?,?,?,?)').bind(id,p.id,p.title,p.price_satang,manualDelivery(env)?'manual':p.original_key)),...(contact?[env.DB.prepare('INSERT INTO rr_contacts(order_id,method,value) VALUES (?,?,?)').bind(id,contact.method,contact.value)]:[])])}catch{const previous=await env.DB.prepare('SELECT * FROM rr_orders WHERE owner_hash=? AND request_id=?').bind(owner,b.requestId).first();if(previous){const its=await orderItems(env,previous.id);if(JSON.stringify(its.map(x=>x.product_id))===JSON.stringify(ids)){const view=await orderView(env,previous,its);if(!contact||JSON.stringify(contact)===JSON.stringify(view.contact))return json(view)}}fail(409,'กรุณาลองสร้างคำสั่งซื้อใหม่')}
  return json(await orderView(env,order,await orderItems(env,id)),201);
 }
 const wallGet=path.match(/^orders\/([a-f0-9-]+)\/wall4k\/([A-Z0-9-]+)$/);
 if(wallGet&&method==='GET'&&manualDelivery(env)){
  const [,orderId,id]=wallGet,order=await ownedOrder(request,env,orderId,headers);
  if(order.is_test)await admin(request,env);
  if(order.status!=='paid'||!originals.has(id))fail(403,'ยังไม่มีสิทธิ์ดาวน์โหลด');
  await limit(request,env,'wall4k',100);
  const permitted=()=>env.DB.prepare(`SELECT 1 FROM rr_orders o JOIN rr_order_items i ON i.order_id=o.id
    JOIN rr_payments p ON p.order_id=o.id AND p.receipt_id=o.receipt_id AND p.amount_satang=o.total_satang
    JOIN rr_settings s ON s.key=? AND s.value=?
    WHERE o.id=? AND o.owner_hash=? AND o.status='paid' AND i.product_id=? AND i.unit_price_satang=900`)
    .bind('jpg:'+id,originals.get(id)[1],orderId,order.owner_hash,id).first();
  if(!await permitted())fail(403,'ไม่มีสิทธิ์รับภาพนี้');
  const data=await loadWall(env,id);
  if(!await permitted())fail(403,'สิทธิ์เปลี่ยนแปลง');
  return new Response(data,{headers:{'Content-Type':'image/jpeg','Content-Disposition':'attachment; filename="'+id+'-4K.jpg"','Content-Length':String(data.length)}});
 }
 const match=path.match(/^orders\/([a-f0-9-]+)(?:\/(receipt|qr|downloads|calendar))?$/);
 if(match) {
  const [,id,action]=match;const order=await ownedOrder(request,env,id,headers);
  if(!action&&method==='GET')return json(await orderView(env,order,await orderItems(env,id)));
  if(action==='calendar'&&method==='GET')return openBook(env,order,request);
  if(action==='qr'&&method==='GET'){const l=await requireLive(env,request);if(!['pending','review','rejected'].includes(order.status)||order.expires_at<=now())fail(409,'คำสั่งซื้อนี้ไม่รับชำระเพิ่ม');return fileResponse(env,l.settings.payment_qr_key)}
  if(action==='receipt'&&method==='POST') {
   await limit(request,env,'receipt',10);if(!['pending','rejected','review'].includes(order.status))fail(409,'รายการนี้ไม่รับหลักฐานเพิ่ม');
   if(order.expires_at<=now()&&order.status!=='review')fail(409,'คำสั่งซื้อหมดอายุ กรุณาติดต่อร้านหากโอนแล้ว');
   const bytes=await boundedBody(request,manualDelivery(env)?SMALL_FILE_LIMIT:MAX_RECEIPT),mime=imageType(bytes),digest=await hash(bytes);
   const previous=await env.DB.prepare('SELECT id,order_id FROM rr_receipts WHERE sha256=?').bind(digest).first();if(previous){if(previous.order_id===id&&previous.id===order.receipt_id)return json({ok:true,status:order.status});fail(409,'หลักฐานนี้ถูกส่งแล้ว กรุณาตรวจสอบรายการเดิม')}
   const receiptId=uid(),key='receipts/'+id+'/'+receiptId;await files(env).put(key,bytes,{httpMetadata:{contentType:mime}});
   try {const r=await env.DB.batch([
    env.DB.prepare('INSERT INTO rr_receipts(id,order_id,object_key,sha256,mime,size_bytes,created_at) SELECT ?,id,?,?,?,?,? FROM rr_orders WHERE id=? AND status IN (?,?,?) AND COALESCE(receipt_id,?)=?').bind(receiptId,key,digest,mime,bytes.length,now(),id,'pending','review','rejected','',order.receipt_id||''),
    env.DB.prepare('UPDATE rr_orders SET receipt_id=?,status=?,rejection_reason=NULL WHERE id=? AND status IN (?,?,?) AND COALESCE(receipt_id,?)=? AND EXISTS(SELECT 1 FROM rr_receipts WHERE id=?)').bind(receiptId,'review',id,'pending','review','rejected','',order.receipt_id||'',receiptId)
   ]);if(r[0].meta.changes!==1||r[1].meta.changes!==1)fail(409,'รายการเปลี่ยนแล้ว กรุณาโหลดใหม่')}catch(e){await files(env).delete(key);if(e instanceof HttpError)throw e;fail(409,'หลักฐานซ้ำหรือรายการเปลี่ยนแล้ว')}
   return json({ok:true,status:'review'});
  }
  if(action==='downloads'&&method==='POST') {
   const delivery=await orderView(env,order,await orderItems(env,id));if(delivery.deliveryMode==='manual')fail(409,'ร้านจะส่งไฟล์ให้ตามช่องทางที่ระบุในคำสั่งซื้อ');
   await limit(request,env,'download',30);if(order.status!=='paid')fail(403,'ดาวน์โหลดได้หลังร้านยืนยันเงินเข้าเท่านั้น');const b=await bodyJson(request);
   if(typeof b.productId!=='string'||!validId(b.productId))fail(400,'รหัสสินค้าไม่ถูกต้อง');const item=await env.DB.prepare('SELECT * FROM rr_order_items WHERE order_id=? AND product_id=?').bind(id,b.productId).first();if(!item)fail(404,'ไม่พบสินค้าในคำสั่งซื้อ');if(!await env.FILES.head(item.original_key))fail(503,'ไฟล์ยังไม่พร้อม กรุณาติดต่อร้าน');
   const token=randomToken(),expiresAt=now()+5*60000;await env.DB.prepare('INSERT INTO rr_download_tokens(token_hash,order_id,product_id,owner_hash,expires_at) VALUES (?,?,?,?,?)').bind(await hash(token),id,item.product_id,order.owner_hash,expiresAt).run();
   await env.DB.prepare('DELETE FROM rr_download_tokens WHERE expires_at < ?').bind(now()-86400000).run();return json({url:'/api/downloads/'+token,expiresAt});
  }
 }
 const download=path.match(/^downloads\/([a-f0-9]{64})$/);
 if(download&&method==='GET') {
  const owner=await guest(request,env,headers),digest=await hash(download[1]);
  const row=await env.DB.prepare('SELECT t.*,i.original_key FROM rr_download_tokens t JOIN rr_order_items i ON i.order_id=t.order_id AND i.product_id=t.product_id JOIN rr_orders o ON o.id=t.order_id WHERE t.token_hash=? AND t.owner_hash=? AND t.used_at IS NULL AND t.expires_at>? AND o.status=?').bind(digest,owner,now(),'paid').first();if(!row)fail(403,'ลิงก์หมดอายุ ใช้ไปแล้ว หรือไม่มีสิทธิ์ กรุณาขอลิงก์ใหม่');
  const file=await env.FILES.get(row.original_key);if(!file)fail(503,'ไฟล์ยังไม่พร้อม กรุณาติดต่อร้าน');
  const used=await env.DB.prepare('UPDATE rr_download_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM rr_orders WHERE id=? AND status=?) RETURNING token_hash').bind(now(),digest,now(),row.order_id,'paid').first();if(!used)fail(403,'ลิงก์หมดอายุหรือใช้ไปแล้ว');
  return new Response(file.body,{headers:{'Content-Type':'image/jpeg','Content-Disposition':'attachment; filename="'+row.product_id+'.jpg"','Content-Length':String(file.size)}});
 }
 fail(404,'ไม่พบรายการ');
}
export async function onRequest(context) {
 const cookies=[];let response;
 try{response=await dispatch(context.request,context.env,cookies)}catch(e){response=json({error:e instanceof HttpError?e.message:'ระบบขัดข้องชั่วคราว กรุณาลองใหม่ภายหลัง'},e instanceof HttpError?e.status:503)}
 const h=new Headers(response.headers);h.set('Cache-Control','no-store, private');h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','no-referrer');h.set('Cross-Origin-Resource-Policy','same-origin');if(!h.has('Content-Security-Policy'))h.set('Content-Security-Policy',"default-src 'none'; frame-ancestors 'self'; sandbox");for(const value of cookies)h.append('Set-Cookie',value);
 return new Response(response.body,{status:response.status,headers:h});
}
