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
const editions={"dragon": {"title": "ปฏิทิน 2570 · มังกรทองมีชีวิต", "size": 2530502, "digest": "85a3f24c8bbb4dc5c50c243140aca77cf34f11cd1d810236eea68ce4903561b9"}, "desk": {"title": "ปฏิทิน 2570 · ตั้งโต๊ะมีชีวิต", "size": 3549391, "digest": "22cd27d4b79b885ace9a1368bc9bb4a22a0b7a20bbf6c392e1d8d1209f1b98a2"}, "memory": {"title": "ปฏิทิน 2570 · ความทรงจำ", "size": 3557767, "digest": "31f3bd2e9c564be86cf5eb3db157ba9ad8443e6c15338aa8e162c3f61cdbf831"}};
function variant(key){
 if(typeof key!=='string'||!Object.hasOwn(editions,key))fail(400,'ไม่พบรุ่นปฏิทิน');
 return editions[key]
}
async function loadVariant(env,key){
 const v=variant(key),data=new Uint8Array(v.size);
 for(let i=0;i<v.size;i+=700000){
  const part=await files(env).get('living/'+v.digest+'/'+i);
  if(!part)fail(503,'ยังไม่ติดตั้งปฏิทินรุ่นนี้');
  data.set(part.body,i);
 }
 if(await hash(data)!==v.digest)fail(503,'ไฟล์ปฏิทินไม่ครบ');
 return new TextDecoder().decode(data)
}
async function installVariant(request,env,key){
 const v=variant(key),bytes=await boundedBody(request,v.size);
 if(!manualDelivery(env)||await hash(bytes)!==v.digest)fail(400,'ไฟล์ไม่ตรงกับรุ่นที่ตรวจแล้ว');
 for(let i=0;i<v.size;i+=700000){
 const chunk=bytes.slice(i,i+700000);
 await env.DB.prepare('INSERT INTO rr_small_files(key,mime,size_bytes,data) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data,size_bytes=excluded.size_bytes').bind('living/'+v.digest+'/'+i,'application/octet-stream',chunk.length,chunk.buffer).run()
 }
 await loadVariant(env,key);
 await putSetting(env,'living:'+key,v.digest).run();
 await audit(env,'installed_'+key,null);
 return json({ok:true})
}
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
 if(order.status!=='paid'||![9900,16800,33600,50400,67200].includes(order.total_satang)||
 !await env.DB.prepare('SELECT 1 FROM rr_order_items i JOIN rr_payments p ON p.order_id=i.order_id WHERE i.order_id=? AND i.product_id=? AND i.unit_price_satang=? AND p.amount_satang=? AND p.receipt_id=?').bind(order.id,BOOK,order.total_satang,order.total_satang,order.receipt_id).first())fail(403,'ยังไม่มีสิทธิ์เปิดปฏิทิน');
}
function purchased(item){
 const k=item.original_key||'';
 const keys=k.startsWith('set:')?k.slice(4).split(','):k.startsWith('living:')?[k.slice(7)]:['classic'];
 if(keys.length>4||new Set(keys).size!==keys.length||keys.some(x=>x!=='classic'&&!Object.hasOwn(editions,x))||
 (item.unit_price_satang!==16800*keys.length&&!(item.unit_price_satang===9900&&keys.length===1&&keys[0]==='classic')))fail(409,'ตรวจสอบสิทธิ์ปฏิทินไม่ได้');
 return keys
}
const bookTitle=k=>k==='classic'?'มหามงคลครบเครื่อง 2570':editions[k].title;
async function openBook(env,order,request){
 await entitled(env,order);
 if(order.is_test)await admin(request,env);
 const [item]=await orderItems(env,order.id);
 const keys=purchased(item);
 const key=new URL(request.url).searchParams.get('variant')??(keys.length===1?keys[0]:null);
 if(!keys.includes(key))fail(403,'ไม่ได้ซื้อปฏิทินรุ่นนี้');
 const result=await renderEdition(env,'calendar:'+order.id+(keys.length>1?':'+key:''),key==='classic'?null:key);
 if(new URL(request.url).searchParams.get('download')==='1'){
  result.headers.set('Content-Disposition','attachment; filename="RuayRuay-2570-'+key+'.html"');
  result.headers.set('Content-Type','application/octet-stream');
 }
 return result;
}
async function renderEdition(env,scope,key){
 const source=key?await loadVariant(env,key):await loadBook(env);
 const namespace=await hash(scope);
 const html=key?source.replaceAll("rr2570.","rr2570."+namespace+".").replace("ruayruay.memories.2570","ruayruay.memories.2570."+namespace):source.replace("ids.length===7?'trial':'owner'","ids.length===7?'trial':'"+namespace+"'");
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
// Return SQLite blobs as hex rather than JSON arrays of hundreds of thousands of integers.
const hexPairs=Array.from({length:256},(_,n)=>n.toString(16).padStart(2,'0'));
function toHex(data){
 if(data.toHex)return data.toHex();
 let out='';
 for(let i=0;i<data.length;i+=8192){
  const parts=[];
  for(let j=i;j<Math.min(i+8192,data.length);j++)parts.push(hexPairs[data[j]]);
  out+=parts.join('');
 }
 return out;
}
async function getWallChunk(env,key){
 const row=await env.DB.prepare('SELECT hex(data) AS payload FROM rr_small_files WHERE key=?').bind(key).first();
 if(!row)return null;
 if(Uint8Array.fromHex)return {body:Uint8Array.fromHex(row.payload)};
 const text=row.payload,body=new Uint8Array(text.length/2);
 for(let i=0;i<body.length;i++){
  const a=text.charCodeAt(i*2),b=text.charCodeAt(i*2+1);
  body[i]=(a>64?a-55:a-48)*16+(b>64?b-55:b-48);
 }
 return {body};
}
async function loadWall(env,id){
 const [size,digest]=originals.get(id),data=new Uint8Array(size);
 for(let n=0;n<size;n+=700000){
  const chunk=await getWallChunk(env,wallPart(id,n/700000));
  if(!chunk||chunk.body.length!==Math.min(size-n,700000))fail(503,'ไฟล์ไม่ครบ กรุณาติดต่อร้าน');
  data.set(chunk.body,n);
 }
 if(await hash(data)!==digest)fail(503,'ตรวจไฟล์ไม่ผ่าน กรุณาติดต่อร้าน');
 return data;
}
const partDigests=new Map(Object.entries({"RR-001":["5da0c9502f87fd6a42a96a22c321e444a134d45cf157fbd3d9cacdf06f7a67e4","1b3e363d5a2e8391484ad23fc5d0d2343a830462524c7d6f8978882f5ea499f2","164a6975f673e50ead1ad3681a958a4280e727340ca15affb0cd3f54e52f8de7","a1d627dced35c66516f854b5d46968c671b001b9db08239a6bb9592fab41cd9c","c02be70adc0676b34bd75ec17834d79fcf9d94c70ccc8ed3e02757e2bfbdcb3c","04c1a327891be6a840732ad4361a854461b1219d96c46bc35e66faa36942518e"],"RR-002":["fa79a12b16f8e8c38d414a4bd240a7138de60bda189254e77be1c8a645f25a97","71bb684a0e0e23f3e6c00af907fc5ec4eefd1baa624d1d7f2c7979e3028f5370","9d55bd4a5427f9b9c010984bfcc0a2adfaea1cace63adef9beb4557b314d7fe0","e163d85c6d236ec1fa4e140598488eb2285b1cd87fe07a1d9b49aa06149e9aa7","343f483a21df435eef9e02c17a9e4f5b0a08646658f922c436bdb35589a90a5f"],"RR-003":["f335ffd0adbafa133510b3cb5735629c3da4f524d41953729137f53fb995babc","d389ddfc9f6c34e3b6621b217ab2d782834d33bccb871845c2d890d403cf6787","902bff7b68f51a073a9e4bf83a8bdd3427cd5016d2a101986aecdc8423cfe0aa","228b20ed7c5eae56bc8336e82d7304db1b06507641619c6c6f28ef3a24f683a5","951c02ff7df94ccb500213f0dca2cc54658ced4a038327d30eb4f96b9014cac4","81f1e50c0ceb80aae88e4df7a3a0da94f10591a9e2037819e98826333054622c"],"RR-004":["55ed69c94bf3750d1f2dfe23c55bd808988913c4efe3138546ccaa19a4c7d3af","e9ff8f47fbf3a6edd6cbce3513c93a6679c211a6bd2fe4a4bb574991e1e2ea99","679cf14df415c85747e8d46d56bc6812c3129410c61ca5af739cd9204138a4ff","8da4ebcf0eabff78b5e0dada85e0d9822ac6c157033db6b56c78277e1fbb43e9","96a3c491f88c0d5781926c3f333c5e2e63f917facab57786bcb4851f66ce0ffc","2da9e50b98f85dbd93c6e1718327908da9348da7862311321bb8ba49b135d98b"],"RR-005":["38ae037de54779da265f89a41ca45475003b4c3d90ae665129dd1af0fe49d8ef","ba23d1ea9e5901b620c4a1129cef574f31d846cee7a2c10b8fec825e0ea3b85e","358e8445d6937feadc85da5a035c1b1c5628ca29b65beb1dcfb75c96ed38236b","f90df442c9d322aa8404b702deba41dfccce3ec0df72b6918b538a4c37c0430e","f31cff469bebb7402232ea81e21eb3251a63c092e3893dc9b84256c326b6e0bd","5fc7b91df7596754cf6f9ec00c1524ff9a5d283f4079b9020fbb07ddd1272314"],"RR-006":["6a1d4e64b88243be3c231ef3e02de5e5697acdf5028e2db37533a7141ef76cec","31cef71c66f9320f6c8010217bff10d5269533afe7a3c361b064d68956109c39","e4a265a45b3802ba9e0a775f2dae4ea5aa263f0d6f8a4fae393396a1e6892478","43f511d2d709a9c211cdcf15b8a29d222c91631a4486787d1e88c9d01be89729","34c12914be79bc030430c5fcff5e5f5a7b9ab150104a2e5bee446d00d4e71609","be8611fd46d10bd5140b359e557264dc4cb1ccbe60ae6f93e8b83f9458837d19"],"RR-007":["5c6b15088631b6ac866a4378e0ea5aa51afbac2b33e955be80d8ba8e5a759a1b","4e535d92ab01d58ac32551b6e5e4b11d94765367153978c8e4d8cf98fd731cd5","817e66afb8039c78a423d74e49d4431224ad700147917fde32cca4e2aec3cdc1","2902bb18634e86a99bccecf9b06584d910d726bceba7232c609ba91dc3718b8a","8bf14f76a46c7f6b8d75060cd518a1ef5e51487e67b71518559fd4e5bbb39af5","6285700632350b326e7c8c0f1f3dcba78879a18628ff523f9e27e355f972253e"],"RR-008":["1b05d84ed07536b81f8c851dd13cabfa19d0e03a5bf93781b715900ae4553572","06cfcc2e779481ba16007a0d33b8b902edf41848ef568d3e8671d88cd372fde9","d289f02d7d00cd5a8415609993f6cefa2fb21d1ef6963f20458390470c3da4b6","e8fa4895839aca2cfee198079f18025ea29f938cb510c0b57ec2f7fb7e6e2a8e","f9d91444ac79ddbf6a5549bf90da3eccc1b171099d9bdf5bc0243606d0bbd5d6"],"RR-009":["f2451f8d95d50ba3391d9681a2d4c617aee4d98acfac62761dc083a345501b68","6d47ea1f905060fabdfbad89e8a32980d34b7407886b79979dca4eba7a01222c","b1c9d8ed246f7bff85b403ec6f6911f73394529e3200ffbf34511225ad6b24e7","b9160f8f52f033bcce9341aca63d4fb447737e53c613abf620ffe5215d2cb1ac","db1aef125a5ef931037635255c72b80c93073bda4c73949b018e5bf4993f7f2f"],"RR-010":["75a441dc64297b3df7ccbbb2230dfa349463703a4c55cade22167049e9271d0b","7a24b85d9a51e9d1fcd0f97e6f8e33c9ac50cfcd02bf2c62890c4e9aacd32cb3","f6f5e5f43ebc94c758295964f64c675589e13fac5b46bd793c0df5233171d52a","ee0e3503178852e0da916549dfcb3bb3e8f8e336e4af4fd56d58ae9f370a599c","9f27e87665581c93d20a3b76f3074d8d491efcf7399c5f2a0d22c49ca7a037e4","be136461b2c36b06f2e45230cec854e4b855af80f6f774bf335c1bfa485278ed"],"RR-011":["e66273f34d9f8e5b77f8028690c522d9d188f7486a41266406a546564a733b20","7932582689f04035936384ec870c1846babff27042b85498ab71014c8e4d3b22","334b014e746480d54bf57b4cc2780a5643404da05d00f63561c16fae17217659","1e151f1433b8f4d31da57644da4e0ecf60b227ef00c6c562f7d6f6cf49e8a689","053c2b5118f741ec2785537fac53d3af8570b88b9d301f4519b5d12e6eac8c96","ebd531eea6691f9d871841036d305ef164fcefe1f43cfac9b21e4b0b012eb696"],"RR-012":["ed6b616aed957e9c4db3cca56ec95d4dd615d8ff406a98c9cc333d5a6524cb06","920fff2720bf57f85ba8dc054e8095a47e732c5be907cdedfc8d4860e98f98e7","41795cdb359bc4f5b25cac8afb5a9069caae074e1d45028b122a33b7550073d3","010e9158e5ef69ae162cec33756033261fb0b245bc0965192dcc4dfcc2980bde","02d8315bcebb90969dc26ec858c949c149c583e1d596c3f4e876a1b8a6e94034"],"RR-013":["975868c6b495ad7fcfd2f8c52a626d978a2558116ca6a73dd0f43f2ff8477704","8be1203f0ea9ab04f866224fbcecf4e4a3f1110ffc8ee4edceaf24ab892cf13f","e4d14e1a12bc7b0e2ae20fc8297d6b341a6df22a13c66f940c7d3d961fcd4399","9ebfefbb2dea2c50476aecfd7adc6eeee75c4bd6b2023063155ceddfb70f6a21","41348142cc64137f97de589972b7c85a348bd17cc5faf83c01430c99ee9ffd1a","c2766a5a82496c637b3e9c6067d04c6500cc3a497d2768c96d6745634f9fdaa2"],"RR-014":["47150dc5c3bbf5c77e9e2b76bfb0fe355692042c90e66f0c4377d56ffbd2c857","a11b8f1c5da540def238fe85bde33f6d86acc47dc3d397f3893cfbe3e7c83d87","c43bbc133a38627d4fd8237a747329a724292b98ba68fe5361685eef3b3132c4","6a9aec2a44775981ed51c7adc6da7af49f5255633a10e5567d9c30c9a7a88027","90ef90c79f55929fd64b5573a923273955d9ede8540ba50cb5862153b1f0ed3d"],"RR-015":["01afc8e937c4944981ae308a6ced58d212c7219afe5d5769b64b44880c12aaa1","c358135b03ea9553282a37e21fcb911a2358cc7c91fefa915d8b2e60176f57ab","9255cda5e4d5a02559a32fd8bbdbc340e8c4df4b2be96c78dc899bc070a87c02","61d0e1c7d1ef187a9e1eb9eeeaf5e05a02c992752b5711cd8344a19b804702bd","89454ebd48af8e427186228f53beebe25b51f075a99a283246637c788f08ebd5","36f073bb5c5881e57a724f5e2707f00b201a1501d6ccc1cd69987d3e62d34761"],"RR-016":["64877fc1f6780835abadc1f44541466e6f98dba77d5a9e7555adf2d974daeef2","9c301410d58e0249e9197ae888e1494f340cee859b76b2ad83e058bab81706ca","a9d931a2d91b49ccbbf4def6ea8f2cffbc6fe32a4cfe6b0d504a5ba7cf469192","04d8487b18d6e772266f119e1f74cba2b9dd7c3f9328b1a6af0a59d3e2afe48a"],"RR-017":["2a5d63933d90cb0b1f63a62a9629e5745329884e3f0931e86de98f629a2ee03b","59798cd6f47e7f502b9cdc335675c3a283086ee35f6316d87fa28a0b67441671","c231859effa8d1ea69f8ed5606b501afcb9b9ec627a287f90dd444bd930fdcee","59d4f3da6100a318044dbeb1070e8f91c0346c62a840d26b1836371826847a1f","b18d478e489b40edaa9f7967646f8829f255e5d2982701a36d49c90e9c84b4e0"],"RR-018":["9dfcd73a9c7470d53ebf44185ac6489eab0beb70a1f54fbcdb09eb0efeb01417","526e5550fbca8ec4cd0127914844914052254bfe2f2a9e908fb57459fbb7b669","4180ebb93a47099da7a5c5b71f2533d439a0b272e7281af2488128a9069a6c6e","300963a89cb95bf96431d41f0dfcd0b9bc4dd54e8185257c1dc4523e3d20ab34"],"RR-019":["fb0d77d33941dcb0dc93a05d9e673530be4b252176b587f0984f814a8fd227fc","83fa79790c0f6d302b63d38e58bd702c67a68b26d50c8b24dccef8f0b9c7f926","f8f2c91146ae3be0ba7f6563ea39f6fe88a48469c94f07f46e15e537f718185d","77dd7372f9a103dd8502985a70ea34195e9eb5d0ccbf64f3f049c2e6fc5b09bb","69eba9b2ae104d0b7f1bbda8bc1efa569029de098d0db8e5836515974394380a","22c52e47cd05be7341f6d434735adc68889170cbc14aca661756153909f1ea1b"],"RR-020":["009327614facab9869afbf96221545887b2098e92351f06bb3a8e44f36c36f00","de0e1dcfaf045fd3d1eeb8bc8d0de68564d21ebec26f34013fb7aa1ebadf9cd6","03609b295820f879db8bbe4eca1708883757850b41fce913a9aaf438988787ef","c1189a474e19e2d4803258d7fad0cdcd66c822bc21aeaabf40d53d09eac40ddb","8d6cdad769b2bad07f4f9ca1c9bf5512ebfeac316afe8339518802b52b84567d"],"RR-021":["d68d4829be288e83d65ee90da5297d184f32a7ffa06638ed6ab40ae898a6d943","c065f78c412fcada10143af3c9969d117d2ca0fda73e9240d64c2f12b1173670","d0edaf96b3c755c809a29482499a739f4c3027c833200db73a6963af4401c9e7","0d7de3a7cb4a75578fc4419cd15d0bafa3592e40b337b859e44cd39572de71e2","e7ccfdb2cdba25776ea4760ecaca37f52ce3a7a8578334102e87d1b5abf8b273","920f6233451d8d888eb00b43a74b8ad15de77620af7da49e856f0b0e1ce44fd7"],"RR-022":["460be8855edf4812e2f6ee73e4398ba8e10cdc6943d7f6d3afe356b4600956d7","51f9f551cb52ad7f8ffed02de8dcb84e7ecc5b1c082863fec67dfb8166375522","6a80df6bb1508f7a8eaa14f7f977c8d48116d18b634c8432e5228253417270f2","06078a26a15cfca049cd33b8ea523af0522d1610d70badf7c01b114b65bc20a7","9a0672bfb7539057ff201b6a7dde2ef19bb27ae7ad36fd1969aae5e9f9834b14","78a5614240d60212407bc1a9ea5e5c8e0057598a4802a867aa929009e6d1ba68"],"RR-023":["47b990d86b63497c41617e8c5ba66692b722f075af3a7d06bb47fb3d0b3ee934","2ec701692ef5f0d57f2830a0cd3e5b476f01dc5335aaba05750e99de8ed2b00c","864c57a260b530d9d6bff30a157b01eb6965bf914a619aa2f4dbf4da3b17211e","8165c68e073ca054f3784469328540cce3e13cacd38f5e4a8a95dd411eae9567","0fa848a32949ac9138c35abbb276138c85cbe575d2390d1233f921455c7df449"],"RR-024":["b717055c53dd73ad073114e829e5e8449ee74f8c6588257e5a1fe51fef42dac2","fc25bfac81bb1e1622380b75a6f71e748b6a1e42c3e75d1f456263394afef4f8","2671a72fee36441831ec80833a72fe0ce6183abb784dcb8bd48394c0bbf58f87","f57a097e45980abb73547709d411c3d0fadfaa4d5080ebdfa3d9d7adfb4b186e","369f7fdf9f28698c70007986650f6dcc90ca080518e7330d6a51eebab21743ef","4118b1424028dbd58d2dcf33684623e73e2d16ef8d97348d01bc4e2770cc4687"],"RR-025":["a6f79a49212077e8ce0f1e41bd5fb6c131a17b43106388a58f26dc337d87c597","409f8d11561d0c85b8aa6c588260f5c2fdb99a1ee4c99014c0da731599976e9f","545eab09ecb4a3388e5089acc8eb28648bc128ba0235eb9ceb93bd51075af22d","93385840a579b09a337cef49f4fd8c63411d39ace7c0769d553697f92c8995bc","2988944626ae8f43e9aa47e3bc803842977fbe84e6252d4ae7280d3f8ec991fb","1ccb6ad9a089049da106f4d63836ef86bee8069a1d6e8b64fd8b642189e1b1c6"],"RR-D1-01":["8b463890f27e250ff50ccef6651fac813cdb6cd92356098209f6da675ed1fbe6","b72f6fcbc1e974874790bdb6259dcc014e3c4921e97548e5ad2858a2142db2cf","6f6e7b4a2813e6279b6d1b676470bb83d1efdb73a6a2512a389ec5402af36419","6f6ccfa775424f9fa133f225b0b69432b61f8587268d4d1e9c4e0732dc7acdbc"],"RR-D1-02":["43f003c92d7e5a59648883caddb40d0b5ed3cb072c5e5c625aa6911b4658c04e","c14defd4746efe0ee258bbcd1ad89e0d0b1b1c448e65beef2b6468801e5d9acd","841da3b935eef1e2f5ed4aeb22f4ce1a9a9903c4b59626c280448f06524f452c","2e80347e941dbf23cd5a9bc90605b09f37655f4268d37cbc0d264f290d65f386"],"RR-D1-03":["154a812233cd01a91524681bfdc3b703affaecaa8e949afe3eac7801febb8994","99e71d608638adbced8ae7191ed1f58a8907fa316c683ee64429bba732717cb8","be29bc0a8270115b4538fcc517ec36f2e08cb55b21c601c89865ae09fb9a3500","a5f13b939e561ff90b6590b523860dbf308941ef129dbda68594b24e94757c17","5313e8959f70ce07d5da15ece1381d8411c17dde1272afdb9f8617ee9308c5aa"],"RR-D3-01":["430b10974ef865091599391e50550f13812c729c7059769df76da1f62228eb22","b3bd4e729e389e485c1085d5c0fdbe73d29c208884d796d22db72701a7cd2f2c","bed41980cee76797abb9875d26259971b6a3c0a895219e9a57906e6920b90712","ce4da4cdf42b8d02a03b857de6aafd8df015058694f33548a4701bf32b066438","bfee87ead875d49d6485d8035205279cde02779eac5e386a3a58dc5d924847af","cb3920c155d00e63cb46a62b0a9ea9a155dd82a81afb95c3bd7d580d7c61c2a6"],"RR-D3-02":["8ac6b6b64b5ed736fdde1a3f0a08e6799f155fe81e2e7fceb7eb8b80077248b5","2bc05dc11e5f351c5f25a3c0350720f54fab55c98baf931744812ed1bf48a507","473b32b29fa2240d869f937bdcc338bc9b7618857f2227f8acd6a28504e3c93a","241f48e76e0d7137e07c2eb314439166de59d189ccb2781c661b402a2947f7bc","601d567c53ceba91c21d4b99f6154685d001fd99f5d671bb17928d1676d734aa"],"RR-D3-03":["377e02696b6588526212440c2c559c1bb2cc386f9c84e7b14c0f0c9bc332edc8","9934d73161fd9bb98f536cbcd8ee0d8edfe72b341906f6bb8fdde3c6444879dd","e3f09b20bf40a76b57a57eaa0be601c9bd8c9d2bf6f27e0c5c9083cff8ff0cf0","258c06eb0a147eea16b1b337e76cae10ad8946a02f558c8caaa148918e1088a6"],"RR-D4-01":["d2e78847fce440f038aff17f6500119d10d74620929de36f54678d54dd256db3","5bef49656ef685e70548869f7cb90b850940eb7b2f515e5599d37fb4da6d8bdb","e8835754abfabec8e45c19070dbfbe86b556f0819f6840b387003260d923ff49","0ca0acde424e259d2f86d076a29064376ad2094d15a713ec4084453a2ebee6e0"],"RR-D4-02":["19d6e244d58fcc69ba711a1f1942831e40cee32eaed11e6be726f49435b22a14","f439d0b065bbcf3da1eb4ce122607eb5be8860c30b7018f763dbce06acebdba3","ec88d356b871ebda0f38330a58532c7df751521fc88df1b35193c3243b8d79ac","bd22848f7fe3d34a694e127f44dc1247de936c5ac7fdec6b3b8ee3b7d876ab17"],"RR-D4-03":["a1420d368ba4e2df509163010c1c7370bf77d7fe541db0d458a2d707d7ecb9d4","826403f20c7ec448f1b6097e97a133fa055678c381b6ed6651d7cf6fde3c209e","5dbcc1a89b96f6fdb2eee67c27aea6f2a4588e41488b8d898cf753cacc014e65","2b0d2089545245f92e7cf0c6036f4bcd6a3dff16d90ed5f0df14a46c32c37ce1","5b1b47753a2bb26a9b5255cab6e7d945fcf3904b0e50e5e90d33305b805c889d"],"RR-D5-01":["f37405ba33a198b4afe848a4c2d228fa231894f37a0a1daec62274253de174b2","bf206df609dd5f222aafe22bf5e424848d7f7341b1ddbbd4baf41ead68ba50cf","72f8058ee07c0d1ef747bf7e61acb1c371e4eaffd5a82997e898272bdcc95d1a","4899fe275edeb24f7b548154ebb21a1cd174ba0653848d64050c632858175e3c"],"RR-D5-02":["3776c21cd52b375b8aebac53b42ebe49ab58a896890c60cc06fff61de10e5efc","767b5e001424a04360aa10ab3c9702f770d24a81d3ecda02a4330c99fcf67211","471a4e243dc950875a5b4e3b1b3baa21a98afcb891c4e24df9467a8b084fdd5f","d5f4a16bc05188012473d20b84a09273eef49d3cdcbfce3e3a6d94c38a9c4f5e","c55545acc3e764227b792767fba19e39897124e5d346a263fb57c5f65c59842e"],"RR-D5-03":["a63cb29861d078b3f61918d2031fceb8fee3fab9ba995e13f592e25c52347b15","ff2311c1c00b0a80e82b66087ee052cb73c3a4fd0884e690c3f19d22ac707d65","7b6a03d3e782c72773ddb1d835ed10fb2d40c9796a9b8bd3a2bb353cc12d2385","d0c8c264213377595e127a868d7e20d27342b047adc03e8a4bcbb185f6427445","3d44fd61c5b1f1dc30923e1f200cbddf8bfd46352063fda53e172cecb867e88e","3659dd55630980f39df57654601a1c022a979f2f91988eb4d2bced802e8e4045"],"RR-D6-01":["2a0114e2274ae052239c47c0b0bdee67346a6c35654156f1a6363c566fc2762f","22a099350eab497c0a6b2cf31f3ad612d1c914c970cbe04d0e17e72f97fcc4a0","5b4aaffdb63e59b2a2213fa7a41eb2de35f0d40519eab7fe6b35720aae70dadb","2d077170f47e67b4fd696462c696c44a18117b05cad35fb3b76bc0f6c3eb5184"],"RR-D6-02":["1d69701164b21d145c6f48c882a26a7363e48e940bda6dc1a817a6d2f3ebf24e","86443ba6dcc37d911b00a38e347fb2fe2498a105f05e0f2f564c4be9d494cbc2","b77803d28dea6e1b9af30eda09d572a466a97f1e89c8457567c287701c3fd8cd","98e5f73fd739c623a6520a4d936421c688ccaf2a1a0964916a64534133cf706a","f4f8252c9f85b108c91affb8d5ea9b8a09efe8894e659db2c1ca82666d66c5de","9de88e45e21db97599d3b1979437e8b14c076e957014e8ad47171f9e175d2af2"],"RR-D6-03":["1928cee63298163e525625cadc58c260899d5dddcefcff885d06a9c1cdc48f6a","7de22aef9e3450a95d3bfd6a714aec0eb7a167a9d2aeb153a07457ff674b3a30","8e40a066356d1570d3de2caca0e5c69772f9194a24549679210d3a4f016ee046","9f951afcdd8e90b5446af8449adf8f473e4eee87a61cf4c217df0819d68d4e12","62bed73beb2f32c75ae5deec15fc73042f89a8f90b2b9ce7b6730921e8fed57e","2a365c9defef92f0b9c2a16399196f777f1f710f8fa971dec6715fb91bc7fbab"],"RR-D7-01":["b8c76649dc6f31b2611ff04518d2eb7bc2bdf7f23403ccea74017113867180ea","91115eb8dc59e2734e20c331d211d5c13ba8e87586f10acd07c2a8a9a1c72efb","468bd204f09dc3ec5fca468c6cad4917f89bc103f4d2fadff0b53802a09d7ee5","7a23b65361a17c5051e7de4619eb5a9a81e2f9c28b3a1e66681e51a3004dd815","531721f622a4f0a038f24030d4ec0c29bd0bf44af84766f4a7a456021424728c"],"RR-D7-02":["b6868557f95adaafc4b4edeadbff638c55cc101235f76fc323983dd4824c6c3c","16dc7433cd0aa3762abbc2ce983587ccc1b0aac85f4289105a1733ca1698096d","b8b1a4c0b38623dcc57f4e17630e61de46693c1bafae8e2855362509238f3e99","0f824495de30b5c5e44d093e1a4a7a7d5cf5b5f3ddb2e955087170b2ba8ab46a"],"RR-D7-03":["72a67152c2398f06922cae5cf84f9f8d63e71b3f3bf6516c541d9c610d004e4a","8fd8ca3d4b209eeeac1899a4fe53a07870bca0f6ffb3554402a0da5134e5ce06","60dd645c360336074e2fc5439918dfc0bdba2b5119024fbb83583aff0bd887ca","5357ef7d707fc5aacfbd1022410d0dcfe666980449074763b23e3291a45917b3","562637449c900429de9e09f2f12e700696a063eeaf070fa6348cdaf20d3f5844","092ae55eaf6fdbe63034f1bc30feed426d8817f8eb0f856856e1cc5dd33b9209"],"RR-D8-01":["0622889135296c524696c5293265162b57ce10bb834dc7b1a943b511351558cf","2bd35664314fca194bbbdeaeedeb815bcad1aa8abaf7e4b2ec18a713da0f7562","7e783592ee95b7ff2376f32bfd99918aea6172f86b744e737601a4bb6158838a","295c8c05927d6ddf0694aa5b465d202abb11f0cf1d4acdeab99a0d15e9b1750a","7696d146fd13ce561a505b9d47f7bcb73986b3440037ee5fbb8889cf4ae61079","1dbfb755fee9df5499cf76a1e8361e8b9bda76a538079ec27651b97774a7eca3"],"RR-D8-02":["4666f4ba92fadda8672af3a5386a0a702d70fabc80486850efd0825329606ce0","2947934fd981b7a959d77f6cda9ba72d8396b4662d73c73180b1510a28c13555","8ce4f7bd2cb8dcf0a9d1d97e8ace6eee702764e86769d1251a16b8f2de284855","b3df5e265afef0be10be4a531d03def49d795d287b122643a58fda77c345f628"],"RR-D8-03":["340ae74b45ef3cd7d7b41fc2ce5b8b338a46a1bf068fa4d14650300655732ab3","cf9f97b579ea92b0e03e62c736c130e143f45d7553ce9095f119f8ca0a555a25","a3178ad057bc0a8b0933fa8a74a4d71e0c37305dd9d006cb9968801c418bfdcb","69beb8e52057ff374e5bd708038898a6acafd7ba227f807c34c93bcc5c1b6410","c4460f723e081df80cdbfb9723a10f7d916e0ab57ef2a6bb69d3bac1a1583a10"]}));
async function saveWall(env,request,id,index){
 const [size,digest]=originals.get(id),parts=partDigests.get(id);
 if(index>=parts.length)fail(400,'หมายเลขส่วนไฟล์ไม่ตรง');
 const key=wallPart(id,index),length=Math.min(size-index*700000,700000);
 const data=await boundedBody(request,length);
 if(data.length!==length||await hash(data)!==parts[index])fail(400,'ไฟล์ไม่ตรงต้นฉบับ '+id);
 const insert=expr=>env.DB.prepare('INSERT INTO rr_small_files(key,mime,size_bytes,data) VALUES (?,?,?,'+expr+') ON CONFLICT(key) DO UPDATE SET data=excluded.data,size_bytes=excluded.size_bytes');
 try{
  await insert('unhex(?)').bind(key,'application/octet-stream',length,toHex(data)).run();
 }catch(e){
  if(!String(e).includes('no such function'))throw e;
  await insert('?').bind(key,'application/octet-stream',length,data.buffer).run();
 }
 const saved=await getWallChunk(env,key);
 if(!saved||await hash(saved.body)!==parts[index])fail(503,'อ่านกลับไม่สำเร็จ');
 if(index===parts.length-1){
  const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM rr_small_files WHERE key GLOB ?").bind('wall4k/'+id+'/*').first();
  if(count.n!==parts.length)fail(409,'ส่วนไฟล์ไม่ครบ');
  await loadWall(env,id);
  await putSetting(env,'jpg:'+id,digest).run();
 }
 return json({ok:true,id,index});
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
function safeOrder(order,items) { return {id:order.id,isTest:!!order.is_test,totalSatang:order.total_satang,status:order.status,createdAt:order.created_at,expiresAt:order.expires_at,hasReceipt:!!order.receipt_id,rejectionReason:order.rejection_reason||'',items:items.flatMap(x=>x.product_id===BOOK?purchased(x).map(k=>({id:BOOK,variant:k,title:bookTitle(k),priceSatang:x.unit_price_satang/purchased(x).length})):[{id:x.product_id,title:x.title,priceSatang:x.unit_price_satang}])}; }
async function orderView(env,order,items) {
 const result=safeOrder(order,items);result.deliveryMode=items.every(x=>x.original_key?.startsWith('set:')||x.original_key==='manual'||x.original_key?.startsWith('living:'))?'manual':'automatic';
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

async function lineSetup(db){
 await db.prepare(`CREATE TABLE IF NOT EXISTS rr_line(
 job TEXT PRIMARY KEY,kind TEXT NOT NULL,ref TEXT NOT NULL,nonce TEXT UNIQUE,retry_id TEXT UNIQUE NOT NULL,
 state TEXT DEFAULT 'queued',reason TEXT,remaining INTEGER,created INTEGER NOT NULL,updated INTEGER NOT NULL,
 tries INTEGER DEFAULT 0,next_at INTEGER DEFAULT 0)`).run()
}
async function lineQueue(env,kind,ref){
 const db=env.DB,t=now(),nonce=uid()
 await lineSetup(db)
 const r=await db.prepare(`INSERT OR IGNORE INTO rr_line(job,kind,ref,nonce,retry_id,created,updated)
 SELECT ?,?,?,?,?,?,? WHERE ?='new' OR NOT EXISTS(SELECT 1 FROM rr_line WHERE kind='test' AND created>?)`)
 .bind(kind+':'+ref,kind,ref,nonce,uid(),t,t,kind,t-300000).run()
 if(!r.meta.changes)return false
 if(await lineWake(env,nonce)!==202)console.warn('RR LINE deferred')
 return true
}
async function lineWake(env,nonce){
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),12000)
 try{
  const url=hkOrigin+'/api/rr-line-receipt'
  const opts={method:'POST',headers:{'X-RR-Wake':nonce,'Content-Type':'application/json'},body:'{}',redirect:'manual',signal:controller.signal}
  return (await (env.HUAKATI?env.HUAKATI.fetch(url,opts):fetch(url,opts))).status
 }catch{return 0}finally{clearTimeout(timer)}
}
async function lineProbe(env){
 // Future next_at keeps this single-use connectivity check out of both dispatchers.
 const db=env.DB,nonce=uid(),key='probe:'+nonce,t=now()
 await lineSetup(db)
 await db.prepare("INSERT INTO rr_line(job,kind,ref,nonce,retry_id,created,updated,next_at) VALUES(?,'probe','none',?,?,?,?,?)")
 .bind(key,nonce,uid(),t,t,8640000000000000).run()
 try{
  const status=await lineWake(env,nonce)
  const row=await db.prepare('SELECT nonce IS NULL ok FROM rr_line WHERE job=?').bind(key).first()
  return json({connected:status===202&&!!row?.ok,status,ms:now()-t})
 }finally{
  await db.prepare("DELETE FROM rr_line WHERE kind='probe' AND (job=? OR created<?)").bind(key,t-60000).run()
 }
}
async function lineStatus(db){
 await lineSetup(db)
 const [history,last,pending,backlog]=await db.batch([
 db.prepare("SELECT kind,state,updated,reason,remaining,tries FROM rr_line WHERE kind<>'probe' ORDER BY updated DESC LIMIT 20"),
 db.prepare("SELECT max(updated) t FROM rr_line WHERE state='sent'"),
 db.prepare("SELECT count(*) n FROM rr_orders WHERE status='review' AND is_test=0"),
 db.prepare("SELECT count(*) n FROM rr_line WHERE kind<>'probe' AND state IN ('queued','sending','retry')")])
 return json({history:history.results,last:last.results[0].t,pending:pending.results[0].n,backlog:backlog.results[0].n})
}
async function dispatch(request,env,headers,ctx) {
 const url=new URL(request.url);const path=url.pathname.replace(/^\/api\/?/,'').replace(/\/$/,'');const method=request.method;
 if(path==='owner-start'||path==='owner-return')return ownerFlow(request,env,headers,path);
 if(!['GET','POST','PUT'].includes(method))fail(405,'ไม่รองรับวิธีเรียกนี้');
 if(method!=='GET'&&request.headers.get('Origin')!==url.origin)fail(403,'กรุณาทำรายการจากเว็บไซต์ร้านเท่านั้น');
 if(path==='config'&&method==='GET') {
  if(!env.DB||(!manualDelivery(env)&&!env.FILES)||!credentialsReady(env))return json({enabled:false,mode:'setup',deliveryMode:manualDelivery(env)?'manual':'automatic',message:'ร้านยังไม่เปิดรับชำระเงินจริง'});
  try{const l=await checkoutAvailability(env,request);return json({autoWallIds:[...originals.keys()].filter(id=>installed(l.settings,id)),variants:Object.keys(editions).filter(k=>l.settings['living:'+k]===editions[k].digest),calendarPriceSatang:(await env.DB.prepare('SELECT price_satang FROM rr_products WHERE id=?').bind(BOOK).first())?.price_satang,wallpaperIds:l.enabled?await availableWalls(env,l.settings):[],calendarReady:l.enabled&&await bookReady(env),enabled:l.enabled,deliveryMode:manualDelivery(env)?'manual':'automatic',mode:l.isTest?'owner-test':l.enabled?'manual':'closed',recipient:l.enabled?l.settings.payment_recipient:undefined,message:l.isTest?'ทดสอบส่วนตัวของเจ้าของร้าน ยังไม่เปิดขายต่อสาธารณะ':l.enabled?'ร้านตรวจเงินเข้าด้วยตนเองก่อนส่งไฟล์':'ร้านยังไม่เปิดรับชำระเงินจริง'})}catch{return json({enabled:false,mode:'setup',deliveryMode:manualDelivery(env)?'manual':'automatic',message:'ร้านกำลังเตรียมระบบรับเงิน'})}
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
  if(path==='admin/line'&&method==='GET')return lineStatus(env.DB)
  if(path==='admin/line-probe'&&method==='POST'){
   if(url.origin!=='https://ruayruay.huakathi.com')fail(403,'เฉพาะร้านจริง')
   await limit(request,env,'line-probe',5)
   return lineProbe(env)
  }
  if(path==='admin/line-test'&&method==='POST'){
   if(url.origin!=='https://ruayruay.huakathi.com'||(await bodyJson(request)).confirm!==true)fail(403,'ต้องยืนยันการทดสอบ')
   if(!await lineQueue(env,'test',uid()))fail(429,'เว้นระยะทดสอบอย่างน้อย 5 นาที')
   return json({queued:true})
  }
  if(path.startsWith('admin/living/')&&method==='PUT'){await admin(request,env);return installVariant(request,env,path.slice(13))}
  if(path==='admin/calendar'&&method==='GET'){
   const cfg=await settings(env);
   if(!await prepared(env,cfg))fail(409,'สินค้าไม่พร้อม');
   const qr=await files(env).get(cfg.payment_qr_key);
   if(!qr||await hash(qr.body)!==cfg.qr_digest)fail(409,'ตรวจ QR ไม่ผ่าน');
   return renderEdition(env,'calendar:owner-preview');
  }
  if(path==='admin/calendar'&&method==='PUT')return installBook(request,env);
  if(path==='admin/test-checkout'&&method==='POST'){const b=await bodyJson(request);headers.push(sessionHeader('test',b.enabled?await signedCookie(env,'test','owner',1800):'',b.enabled?1800:0));return json({ok:true})}
  const inspectWall=path.match(/^admin\/verify4k\/([A-Z0-9-]+)$/);
  if(inspectWall&&method==='GET'&&originals.has(inspectWall[1])){
   const bytes=await loadWall(env,inspectWall[1]);
   return json({ok:true,size:bytes.length});
  }
  const wallUpload=path.match(/^admin\/wall4k\/([A-Z0-9-]+)\/([0-9])$/);
  if(wallUpload&&method==='POST'&&manualDelivery(env)&&originals.has(wallUpload[1]))return saveWall(env,request,wallUpload[1],Number(wallUpload[2]));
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
  const choices=b.variants===undefined?[b.variant??'classic']:b.variants;
  if(!Array.isArray(choices)||!choices.length||choices.length>4||new Set(choices).size!==choices.length||
     choices.some(k=>typeof k!=='string'||(k!=='classic'&&!Object.hasOwn(editions,k)))||
     (!calendar&&(choices.length!==1||choices[0]!=='classic'))||(b.variants!==undefined&&b.variant!==undefined))fail(400,'ตรวจรุ่นปฏิทินอีกครั้ง');
  choices.sort();
  for(const key of choices){
   if(key==='classic')continue;
   if(availability.settings['living:'+key]!==variant(key).digest)fail(409,'รุ่นนี้ยังไม่พร้อมจำหน่าย');
   await loadVariant(env,key)
  }
  const itemKey=choices.length>1?'set:'+choices.join(','):choices[0]==='classic'?'manual':'living:'+choices[0];
  const matches=its=>!calendar||(its.length===1&&its[0].product_id===BOOK&&purchased(its[0]).sort().join(',')===choices.join(','));
  if(calendar&&b.productIds.length!==1)fail(400,'แยกสั่งปฏิทินและวอลเปเปอร์');
  if(!calendar&&(!manualDelivery(env)||b.productIds.some(id=>!wallpapers.has(id)||availability.settings['wall:'+id]!=='on')))fail(400,'บางภาพยังไม่เปิดขาย');
  if(typeof b.requestId!=='string'||!/^[-a-f0-9]{36}$/.test(b.requestId))fail(400,'รหัสคำขอไม่ถูกต้อง');
  if((calendar&&!await bookReady(env))||b.contact?.method!=='email')fail(409,'กรุณาตรวจสินค้าและใช้อีเมลสำหรับรับสินค้า');
  const contact=contactDetails(b);
  const ids=[...new Set(b.productIds)].sort();const previous=await env.DB.prepare('SELECT * FROM rr_orders WHERE owner_hash=? AND request_id=?').bind(owner,b.requestId).first();
  if(previous){const its=await orderItems(env,previous.id);if(!matches(its))fail(409,'รุ่นไม่ตรงกับคำสั่งซื้อเดิม');if(JSON.stringify(its.map(x=>x.product_id))!==JSON.stringify(ids))fail(409,'คำขอเดิมมีสินค้าไม่ตรงกัน');const view=await orderView(env,previous,its);if(contact&&JSON.stringify(contact)!==JSON.stringify(view.contact))fail(409,'ช่องทางรับไฟล์ต่างจากรายการเดิม กรุณาสร้างรายการใหม่');return json(view)}
  const products=(await env.DB.prepare('SELECT * FROM rr_products WHERE '+(manualDelivery(env)?'':'ready=1 AND original_key IS NOT NULL AND ')+'id IN ('+ids.map(()=>'?').join(',')+') ORDER BY id').bind(...ids).all()).results;
  if(!calendar&&products.some(p=>p.price_satang!==900))fail(409,"ราคาวอลเปเปอร์ไม่ตรง 9 บาท");
  if(products.some(p=>p.id==='rr-calendar-2570'&&(!p.ready||![9900,16800].includes(p.price_satang))))fail(409,'กรุณาตรวจสอบราคาปฏิทิน');if(products.length!==ids.length)fail(409,'บางภาพยังไม่พร้อมส่ง กรุณาเลือกภาพอื่น');
  if(!manualDelivery(env))for(const p of products)if(!await env.FILES.head(p.original_key))fail(503,'ไฟล์สินค้าบางภาพยังไม่พร้อม กรุณาลองใหม่ภายหลัง');
  if(calendar){
   if(products[0].price_satang!==16800)fail(409,'ตรวจราคาปฏิทินอีกครั้ง');
   products[0].price_satang*=choices.length;
   products[0].title=choices.map(bookTitle).join(' + ');
  }
  if(calendar&&b.quotedSatang!==products[0].price_satang)fail(409,'ราคาปฏิทินเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่และตรวจยอดก่อนสั่งซื้อ');
  const id=uid(),time=now(),total=products.reduce((sum,p)=>sum+p.price_satang,0);const order={id,owner_hash:owner,total_satang:total,status:'pending',created_at:time,expires_at:time+86400000,is_test:availability.isTest?1:0};
  try{await env.DB.batch([env.DB.prepare('INSERT INTO rr_orders(id,owner_hash,request_id,total_satang,status,created_at,expires_at,is_test) VALUES (?,?,?,?,?,?,?,?)').bind(id,owner,b.requestId,total,'pending',time,order.expires_at,order.is_test),...products.map(p=>env.DB.prepare('INSERT INTO rr_order_items(order_id,product_id,title,unit_price_satang,original_key) VALUES (?,?,?,?,?)').bind(id,p.id,p.title,p.price_satang,calendar?itemKey:manualDelivery(env)?'manual':p.original_key)),...(contact?[env.DB.prepare('INSERT INTO rr_contacts(order_id,method,value) VALUES (?,?,?)').bind(id,contact.method,contact.value)]:[])])}catch{const previous=await env.DB.prepare('SELECT * FROM rr_orders WHERE owner_hash=? AND request_id=?').bind(owner,b.requestId).first();if(previous){const its=await orderItems(env,previous.id);if(!matches(its))fail(409,'รุ่นไม่ตรงกับคำสั่งซื้อเดิม');if(JSON.stringify(its.map(x=>x.product_id))===JSON.stringify(ids)){const view=await orderView(env,previous,its);if(!contact||JSON.stringify(contact)===JSON.stringify(view.contact))return json(view)}}fail(409,'กรุณาลองสร้างคำสั่งซื้อใหม่')}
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
   if(!order.is_test&&url.origin==='https://ruayruay.huakathi.com'){
    try{ctx.waitUntil(lineQueue(env,'new',receiptId).catch(()=>console.warn('RR LINE queue failed')))}catch{}
   }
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
 try{response=await dispatch(context.request,context.env,cookies,context)}catch(e){response=json({error:e instanceof HttpError?e.message:'ระบบขัดข้องชั่วคราว กรุณาลองใหม่ภายหลัง'},e instanceof HttpError?e.status:503)}
 const h=new Headers(response.headers);h.set('Cache-Control','no-store, private');h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','no-referrer');h.set('Cross-Origin-Resource-Policy','same-origin');if(!h.has('Content-Security-Policy'))h.set('Content-Security-Policy',"default-src 'none'; frame-ancestors 'self'; sandbox");for(const value of cookies)h.append('Set-Cookie',value);
 return new Response(response.body,{status:response.status,headers:h});
}
