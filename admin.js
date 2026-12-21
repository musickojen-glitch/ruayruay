'use strict';
const $=id=>document.getElementById(id),money=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
let loadedWalls=new Set();
let recipient='',current=null,uploadBusy=false;
function message(text,error=false){$('globalMessage').textContent=text;$('globalMessage').className='status'+(error?' error':'')}
async function api(path,options={}){const r=await fetch('/api/admin/'+path,{credentials:'same-origin',...options});const text=await r.text();let data;
 try{data=JSON.parse(text)}catch{
  const title=text.match(/<title[^>]*>([^<]{1,130})/i)?.[1]||'';
  const code=text.match(/\b1[01]\d{2}\b/g)?.slice(0,3).join(' ')||'';
  throw Error('HTTP '+r.status+' '+title+' '+code)
 }if(!r.ok){if(r.status===401){$('loginPanel').hidden=false;$('adminPanel').hidden=true}throw Error(data.error||'ทำรายการไม่สำเร็จ')}return data}
const post=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function element(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e}
async function loadSetup(){const s=await api('status');renderWalls(s);loadedWalls=new Set(s.installedIds||[]);$('autoCount').textContent='ไฟล์ 4K พร้อมดาวน์โหลดอัตโนมัติ '+loadedWalls.size+' / 46 ภาพ';$('launch168').hidden=!!s.launched168||!s.enabled;$('loginPanel').hidden=true;$('adminPanel').hidden=false;$('setupStatus').textContent=s.enabled?'เปิดรับชำระเงินจริง · ร้านตรวจเงินเข้าด้วยตนเอง':'ยังปิดรับชำระเงินจริง';$('originalUploadPanel').hidden=s.deliveryMode==='manual';const book=s.products.find(p=>p.id==='rr-calendar-2570');recipient=s.recipient||'';$('readyCount').textContent=book?.ready&&book.price_satang===16800?'ปฏิทิน 2570 · 168 บาท':'รอติดตั้งปฏิทินเลขไทย หรือราคาไม่ตรง 168 บาท';$('testCheckout').disabled=!s.prepared;$('recipientName').textContent='ชื่อผู้รับที่ต้องตรวจสอบ: '+s.recipient;$('adminQr').hidden=!s.hasQr;if(s.hasQr)$('adminQr').src='/api/admin/payment-qr?v='+Date.now();$('enableSales').disabled=!s.environmentAllowsLive||!s.prepared;if(!s.environmentAllowsLive)$('setupStatus').textContent+=' · รอเปิด LIVE_CHECKOUT_ENABLED หลังทดสอบครบ';}
async function loadOrders(){const data=await api('orders?status='+$('statusFilter').value);$('orderList').replaceChildren();if(!data.orders.length)$('orderList').append(element('p','ยังไม่มีรายการในสถานะนี้','muted'));for(const o of data.orders){const b=element('button',(o.is_test?'[ทดสอบ] ':'')+money(o.total_satang)+(o.sent_at?' · ส่งแล้ว':o.status==='paid'?' · ชำระแล้ว':''),'order-button');b.append(element('small',o.id),element('small',new Date(o.created_at).toLocaleString('th-TH')));b.onclick=()=>openOrder(o.id).catch(e=>message(e.message,true));$('orderList').append(b)}}
function input(label,type,id,value=''){const l=element('label',label),i=document.createElement('input');i.type=type;i.id=id;i.value=value;l.append(i);return l}
function checkbox(label,id){return input(label,'checkbox',id)}
async function openOrder(id){
 const order=await api('orders/'+id);current=order;const root=$('orderDetail');root.replaceChildren(element('h2','ตรวจคำสั่งซื้อ'),element('p',id,'muted'),element('p','ยอดที่ต้องได้รับ '+money(order.totalSatang),'total'),element('p','สถานะ '+order.status,'badge'));
 const list=document.createElement('ul');for(const i of order.items)list.append(element('li',i.id+' · '+i.title+' · '+money(i.priceSatang)));root.append(list);
 if(order.hasReceipt){const a=document.createElement('a');a.href='/api/admin/orders/'+id+'/receipt';a.target='_blank';a.rel='noopener';a.textContent='เปิดหลักฐานขนาดเต็ม';const img=document.createElement('img');img.src=a.href;img.alt='หลักฐานการโอนของคำสั่งซื้อ';img.className='receipt-preview';root.append(a,img)}
 if(order.autoWall)root.append(element('p','เปิดดาวน์โหลด 4K อัตโนมัติแล้ว ลูกค้ารับได้ในหน้าคำสั่งซื้อ ไม่ต้องแชร์ไฟล์'));
 const calendarOrder=order.items.some(i=>i.id==='rr-calendar-2570');
 if(calendarOrder&&order.status==='paid'){
  root.append(element('p','เปิดปฏิทินได้จากหน้าคำสั่งซื้อในเบราว์เซอร์เดิม'));
  if(!order.isTest){
   const create=element('button','ออกรหัสย้ายเครื่องให้เจ้าของอีเมลเดิม');
   const info=element('p','ส่งรหัสไปยังอีเมลเดิมในคำสั่งซื้อเท่านั้น');
   create.onclick=async()=>{
    create.disabled=true;
    try{
     const r=await post('orders/'+id+'/recovery',{});
     info.textContent='ส่งให้ '+r.email+' เท่านั้น · เลขคำสั่งซื้อ '+id+' · รหัสใช้ครั้งเดียวภายใน 15 นาที '+r.code;
    }catch(e){message(e.message,true)}finally{create.disabled=false}
   };
   root.append(create,info);
  }
 }
 if(order.contact){root.append(element('h3','ช่องทางรับไฟล์'),element('p',(order.contact.method==='email'?'อีเมล: ':'LINE ID: ')+order.contact.value));if(order.contact.method==='email'){const a=document.createElement('a');a.href='mailto:'+encodeURIComponent(order.contact.value)+'?subject='+encodeURIComponent('รวยรวย · คำสั่งซื้อ '+order.id);a.textContent='เปิดเขียนอีเมล (แนบไฟล์และส่งเอง)';root.append(a)}}
 if(order.status==='paid'&&order.deliveryMode==='manual'&&!calendarOrder&&!order.autoWall){
  const form=document.createElement('form');form.append(element('h3','เปิดดาวน์โหลดเฉพาะภาพที่ลูกค้าซื้อ'));
  if(order.contact?.method!=='email'){form.append(element('p','รายการนี้ใช้ LINE จึงส่งไฟล์เองตามเดิม การแชร์ Drive แบบจำกัดสิทธิ์ต้องรับอีเมลลูกค้าตั้งแต่สั่งซื้อ'))}else{
   form.append(element('p','ใน Google Drive ตั้งการเข้าถึงทั่วไปเป็น จำกัด แล้วแชร์เฉพาะไฟล์แต่ละภาพเป็นผู้มีสิทธิ์อ่านให้อีเมล '+order.contact.value+' โดยอนุญาตดาวน์โหลด ห้ามแชร์โฟลเดอร์คลังสินค้า'));
   const fields=order.items.map((item,n)=>{const l=input(item.id+' · '+item.title+' — ลิงก์ไฟล์ Google Drive','url','driveLink'+n,order.driveLinks?.find(x=>x.productId===item.id)?.url||'');l.querySelector('input').required=true;form.append(l);return {item,input:l.querySelector('input')}});
   const check=checkbox('ตรวจไฟล์ตรงรายการ ตั้งเป็นจำกัด และแชร์ให้เฉพาะอีเมลลูกค้านี้แล้ว','driveConfirmed');check.querySelector('input').required=true;const button=element('button','เปิดลิงก์ดาวน์โหลดให้ลูกค้ารายนี้');button.type='submit';form.append(check,button);
   form.onsubmit=async e=>{e.preventDefault();button.disabled=true;try{await post('orders/'+id+'/drive-links',{recipientEmail:order.contact.value,restrictedSharingConfirmed:check.querySelector('input').checked,links:fields.map(x=>({productId:x.item.id,url:x.input.value.trim()}))});await openOrder(id);message('ลูกค้าเห็นลิงก์เฉพาะภาพที่ซื้อในหน้าคำสั่งซื้อแล้ว')}catch(err){message(err.message,true)}finally{button.disabled=false}};
  }root.append(form);
 }
 if(order.status==='paid'&&order.deliveryMode==='manual'&&!calendarOrder&&!order.autoWall){if(order.fulfillment){root.append(element('p','ส่งไฟล์แล้ว · '+new Date(order.fulfillment.sentAt).toLocaleString('th-TH')+' · '+order.fulfillment.note,'status success'))}else{const form=document.createElement('form');const note=input('บันทึกการส่ง เช่น ส่ง JPG ครบทางอีเมลแล้ว','text','deliveryNote');note.querySelector('input').required=true;const check=checkbox('ฉันส่งไฟล์ให้ลูกค้าครบตามรายการแล้ว','sentConfirmed');const button=element('button','บันทึกว่าส่งไฟล์แล้ว');button.type='submit';form.append(element('h3','ส่งไฟล์ให้ลูกค้าด้วยตนเอง'),note,check,button);form.onsubmit=async e=>{e.preventDefault();button.disabled=true;try{await post('orders/'+id+'/fulfill',{sentConfirmed:$('sentConfirmed').checked,note:$('deliveryNote').value});await openOrder(id);await loadOrders();message('บันทึกการส่งไฟล์แล้ว')}catch(err){message(err.message,true)}finally{button.disabled=false}};root.append(form)}}
 if(order.status==='review'){
  const form=document.createElement('form');const ref=input('เลขอ้างอิงธุรกรรมจากรายการเงินเข้าจริง','text','transactionRef');ref.querySelector('input').required=true;ref.querySelector('input').maxLength=120;
  const amount=input('ยอดเงินที่ได้รับ (บาท)','number','amountReceived');Object.assign(amount.querySelector('input'),{required:true,min:'0.01',step:'0.01'});
  const time=input('วันที่และเวลาที่รับเงิน','datetime-local','transferredAt');time.querySelector('input').required=true;
  const bank=checkbox('ตรวจรายการเงินเข้าในบัญชีร้านแล้ว ไม่ใช่ดูจากภาพสลิปอย่างเดียว','bankConfirmed'),recipient=checkbox('ตรวจชื่อผู้รับตรงบัญชีร้านแล้ว','recipientConfirmed');
  const approve=element('button','ยืนยันเงินเข้า');approve.type='submit';form.append(ref,amount,time,bank,recipient,approve);
  form.onsubmit=async e=>{e.preventDefault();approve.disabled=true;try{const amountValue=Number($('amountReceived').value);if(!Number.isFinite(amountValue))throw Error('กรุณาระบุยอด');const result=await post('orders/'+id+'/approve',{receiptId:order.receiptId,transactionRef:$('transactionRef').value,amountSatang:Math.round(amountValue*100),transferredAt:new Date($('transferredAt').value).getTime(),bankConfirmed:$('bankConfirmed').checked,recipientConfirmed:$('recipientConfirmed').checked});await openOrder(id);await loadOrders();message(result.status==='paid'?'ยืนยันเงินเข้าแล้ว ตรวจวิธีรับสินค้าที่รายละเอียดคำสั่งซื้อ':'บันทึกแล้ว')}catch(err){message(err.message,true)}finally{approve.disabled=false}};
  root.append(element('p','ก่อนยืนยัน ให้ตรวจเงินเข้า ผู้รับ ยอด เวลา และเลขอ้างอิงจากธนาคารของร้าน'),form);
  const reject=document.createElement('form');const reason=input('ถ้าข้อมูลไม่ตรง ระบุเหตุผลขอหลักฐานใหม่','text','rejectionReason');reason.querySelector('input').required=true;const button=element('button','ขอหลักฐานใหม่','danger');button.type='submit';reject.append(reason,button);reject.onsubmit=async e=>{e.preventDefault();button.disabled=true;try{await post('orders/'+id+'/reject',{receiptId:order.receiptId,reason:$('rejectionReason').value});await openOrder(id);await loadOrders();message('แจ้งขอหลักฐานใหม่แล้ว')}catch(err){message(err.message,true)}finally{button.disabled=false}};root.append(reject);
 }
 if(order.payment){root.append(element('p','เลขอ้างอิงที่ยืนยัน: '+order.payment.transaction_ref));if(order.status==='paid'){const form=document.createElement('form');const check=checkbox('คืนเงินผ่านธนาคารให้ลูกค้าเรียบร้อยแล้ว','refundCompleted');const b=element('button','บันทึกคืนเงินและระงับดาวน์โหลด','danger');b.type='submit';form.append(check,b);form.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{await post('orders/'+id+'/refund',{refundCompleted:$('refundCompleted').checked});await openOrder(id);await loadOrders();message('บันทึกคืนเงินและระงับดาวน์โหลดแล้ว')}catch(err){message(err.message,true)}finally{b.disabled=false}};root.append(form)}}
}
$('loginForm').onsubmit=async e=>{
 e.preventDefault();$('loginButton').disabled=true;
 try{
  const r=await fetch('/api/owner-start',{method:'POST'});
  const data=await r.json();
  if(!r.ok||!data.challenge)throw Error(data.error||'ไม่สามารถเข้าสู่ระบบ');
  $('challenge').value=data.challenge;
  $('loginForm').submit();
 }catch(err){message(err.message,true);$('loginButton').disabled=false}
};
$('logout').onclick=async()=>{
 try{await post('logout',{});location.replace('/admin')}
 catch{location.reload()}
};
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
$('refreshOrders').onclick=()=>loadOrders().catch(e=>message(e.message,true));$('statusFilter').onchange=$('refreshOrders').onclick;
$('installBook').onclick=async()=>{
 const f=$('bookFile').files[0];
 if(!f)return message('เลือกไฟล์ RuayRuay-Premium-Thai-2570.html',true);
 $('installBook').disabled=true;
 try{
  await api('calendar',{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:f});
  $('fulfillmentChecked').checked=false;await loadSetup();message('ตรวจไฟล์ครบแล้ว กรุณาทดสอบก่อนเปิดขาย');
 }catch(e){message(e.message,true)}finally{$('installBook').disabled=false}
};
$('uploadQr').onclick=async()=>{const f=$('qrFile').files[0];if(!f){message('เลือกไฟล์ QR ก่อน',true);return}$('uploadQr').disabled=true;try{const small=f;await api('payment-qr',{method:'PUT',headers:{'Content-Type':small.type},body:small});$('qrChecked').checked=false;await loadSetup();message('บันทึก QR แล้ว กรุณาสแกนตรวจชื่อผู้รับก่อนเปิดรับเงิน')}catch(e){message(e.message,true)}finally{$('uploadQr').disabled=false}};
$('uploadOriginals').onclick=async()=>{if(uploadBusy)return;const files=[...$('originalFiles').files];if(!files.length){message('เลือกไฟล์ต้นฉบับก่อน',true);return}uploadBusy=true;$('uploadOriginals').disabled=true;$('uploadLog').textContent='';let passed=0;for(const f of files){const match=f.name.match(/^(RR-(?:\d{3}|D[1-8]-\d{2}))(?:_|\.)/);if(!match){$('uploadLog').textContent+='ข้าม: '+f.name+' (ไม่มีรหัสสินค้า)\n';continue}try{await api('products/'+match[1]+'/original',{method:'PUT',headers:{'Content-Type':'image/jpeg'},body:f});passed++;$('uploadLog').textContent+='พร้อมส่ง: '+match[1]+'\n'}catch(e){$('uploadLog').textContent+='ไม่สำเร็จ: '+match[1]+' · '+e.message+'\n'}}uploadBusy=false;$('uploadOriginals').disabled=false;try{await loadSetup()}catch{}message('นำเข้าพร้อมส่ง '+passed+' / '+files.length+' ภาพ',passed!==files.length)};
$('enableSales').onclick=async()=>{try{await post('settings',{enabled:true,recipient,qrRecipientVerified:$('qrChecked').checked,fulfillmentTested:$('fulfillmentChecked').checked});await loadSetup();message('เปิดรับชำระเงินจริงแล้ว')}catch(e){message(e.message,true)}};
$('disableSales').onclick=async()=>{try{await post('settings',{enabled:false});await loadSetup();message('หยุดรับคำสั่งซื้อใหม่แล้ว รายการเดิมยังติดตามได้')}catch(e){message(e.message,true)}};
loadSetup().then(loadOrders).then(()=>{message('พร้อมตรวจคำสั่งซื้อ');return lineStart()}).catch(e=>message(e.message,true));

$("testCheckout").onclick=async()=>{try{await post("test-checkout",{enabled:true});location.assign("/")}catch(e){message(e.message,true)}};

$('launch168').onclick=async e=>{
 const button=e.currentTarget;button.disabled=true;
 try{
  await post('launch168',{confirmedCount:46,priceSatang:16800});
  await loadSetup();message('ปรับปฏิทินเป็น 168 บาท และเปิดขายวอลเปเปอร์ 46 ภาพแล้ว');
 }catch(err){message(err.message,true)}finally{button.disabled=false}
};
function renderWalls(s){
 const walls=s.wallpapers||[],list=$('wallList');
 $('wallCount').textContent='วอลเปเปอร์ · ตั้งเปิดขาย '+walls.filter(w=>w.enabled).length+' / '+walls.length+' ภาพ';
 list.replaceChildren();
 for(const w of walls){
  const line=element('p',w.id+' · '+w.title+' '),button=element('button',w.enabled?'ปิดขาย':'เปิดขาย 9 บาท');
  button.type='button';button.disabled=s.deliveryMode!=='manual';
  button.onclick=async()=>{
   if(!confirm(w.id+' '+w.title+'\n'+(w.enabled?'ปิดรับคำสั่งซื้อใหม่สำหรับภาพนี้?':'ตรวจต้นฉบับ 4K ใน Drive แล้ว พร้อมเปิดขาย 9 บาท?')))return;
   button.disabled=true;
   try{
    await post('wallpapers',{id:w.id,enabled:!w.enabled,originalVerified:!w.enabled});
    w.enabled=!w.enabled;renderWalls(s);message(w.id+(w.enabled?' ตั้งเปิดขายแล้ว':' ปิดขายแล้ว'));
   }catch(e){message(e.message,true);button.disabled=false}
  };
  line.append(button);list.append(line);
 }
}

$('importWalls').onclick=async e=>{
 const button=e.currentTarget,progress=$('wallProgress'),errors=[];
 button.disabled=true;
 try{
  const queue=Array.from($('wallFiles').files);
  async function worker(){
   while(queue.length){
    const file=queue.shift(),id=file.name.split(/[_.]/)[0];
    if(loadedWalls.has(id))continue;
    if(!/^RR-(?:\d{3}|D[1-8]-\d{2})$/.test(id)){errors.push('ชื่อไม่ตรง '+file.name);continue}
    try{
     for(let n=0;n<file.size;n+=700000){
      progress.textContent='ตรวจแล้ว '+loadedWalls.size+' / 46 · '+id+' ส่วน '+(1+n/700000)+' · ไม่ผ่าน '+errors.length;
      await api('wall4k/'+id+'/'+n/700000,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file.slice(n,n+700000)});
     }
     loadedWalls.add(id);
    }catch(err){errors.push(id+' '+err.message);if(errors.length>=2)queue.length=0}
    progress.textContent='ตรวจแล้ว '+loadedWalls.size+' / 46 · คงเหลือในคิว '+queue.length+' · ไม่ผ่าน '+errors.length;
   }
  }
  await Promise.all([worker(),worker()]);
  progress.textContent='เสร็จแล้ว '+loadedWalls.size+' / 46 ภาพ '+errors.join(' · ');
  await loadSetup();
 }finally{button.disabled=false}
};

$('verifyWalls').onclick=async e=>{
 const btn=e.currentTarget;btn.disabled=true;
 const queue=Array.from(loadedWalls),errors=[];let n=0;
 async function worker(){
  while(queue.length&&errors.length<2){
   const id=queue.shift();
   try{await api('verify4k/'+id);n++}catch(err){errors.push(id+' '+err.message)}
   $('wallProgress').textContent='อ่านกลับ '+n+' / '+loadedWalls.size+' '+errors.join(' · ');
  }
 }
 try{await Promise.all([worker(),worker()])}finally{btn.disabled=false}
};

$('uploadLiving').onclick=async function(){
 this.disabled=true;
 const m=$('livingStatus');m.textContent='เลือกไฟล์ Living-2570.html ได้พร้อมกัน 3 รุ่น';
 try{for(const f of $('livingFiles').files){
 const key={MahaMongkol:'dragon',Desk:'desk',Memories:'memory'}[/^RuayRuay-(MahaMongkol|Desk|Memories)-Living-2570/.exec(f.name)?.[1]];
 if(!key)throw Error('ตรวจชื่อไฟล์ '+f.name);
 await api('living/'+key,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:f});
 m.textContent+=' • พร้อมขาย '+f.name
 }}catch(e){m.textContent+=' • '+e.message}finally{this.disabled=false}
}

async function lineRefresh(){
 try{
  const s=await api('line'),fmt=t=>t?new Date(t).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}):'ยังไม่มี'
  const last=s.history.find(x=>x.state!=='cancelled')
  const health=s.backlog?'🟡 รอลองส่งใหม่ / อยู่ในคิว':last?.state==='failed'?'🔴 LINE ส่งไม่สำเร็จ':s.last?'🟢 LINE พร้อมใช้งาน':'⚪ ยังไม่ได้ทดสอบ LINE'
  $('lineHealth').textContent=health+' · ส่งล่าสุด '+fmt(s.last)+' · รอตรวจ '+s.pending+' รายการ'+(last?.remaining!=null?' · โควตาก่อนส่ง '+last.remaining:'')
  const kinds={new:'สลิปใหม่',test:'ทดสอบ',remind:'เตือนซ้ำ',daily:'สรุปยอด'}
  const states={queued:'เข้าคิว',retry:'รอลองใหม่',sending:'กำลังส่ง',sent:'LINE รับแล้ว',cancelled:'ยกเลิก',failed:'ส่งไม่สำเร็จ'}
  $('lineLog').replaceChildren(...s.history.map(x=>element('p',[fmt(x.updated),kinds[x.kind],states[x.state],x.reason||'', 'ลองส่ง '+x.tries+' ครั้ง'].join(' · '))))
 }catch{$('lineHealth').textContent='🔴 ตรวจสถานะ LINE ไม่สำเร็จ'}
}
$('lineRefresh').onclick=lineRefresh
$('lineTest').onclick=async()=>{
 if(!confirm('ส่งข้อความทดสอบ LINE ถึงเจ้าของร้าน 1 ข้อความ?'))return
 $('lineTest').disabled=true
 try{await post('line-test',{confirm:true});await lineRefresh();setTimeout(lineRefresh,4000)}
 catch(e){message(e.message,true)}finally{$('lineTest').disabled=false}
}
const targetOrder=location.hash.match(/^#order=([a-f0-9-]{36})$/)
if(targetOrder)sessionStorage.setItem('rrFocus',targetOrder[1])
async function lineStart(){
 lineRefresh()
 const id=sessionStorage.getItem('rrFocus')
 if(id&&/^[a-f0-9-]{36}$/.test(id)){
  sessionStorage.removeItem('rrFocus')
  await openOrder(id)
  $('orderDetail').scrollIntoView()
 }
}
if($('lineProbe'))$('lineProbe').onclick=async()=>{
 $('lineProbe').disabled=true
 $('probeResult').textContent='กำลังตรวจการเชื่อมต่อ'
 try{
  const r=await post('line-probe',{})
  $('probeResult').textContent=(r.connected?'🟢 เชื่อมต่อ Worker ได้ทันที':'🟡 ใช้คิวสำรอง')+' · HTTP '+r.status+' · '+r.ms+' ms'
 }catch(e){$('probeResult').textContent=e.message}
 finally{$('lineProbe').disabled=false}
}
