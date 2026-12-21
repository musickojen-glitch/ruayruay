
'use strict';
const $=id=>document.getElementById(id);
const money=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
const labels={pending:'รอชำระเงิน',review:'ส่งหลักฐานแล้ว รอร้านตรวจเงินเข้า',paid:'ร้านยืนยันเงินเข้าแล้ว',rejected:'กรุณาตรวจสอบหลักฐานและส่งใหม่',refunded:'ร้านบันทึกการคืนเงินแล้ว'};
let config={enabled:false,deliveryMode:'manual'},activeOrder=null,selection=[],requestId=null,busy=false;
function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function save(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
function message(text,error=false){$('globalMessage').textContent=text;$('globalMessage').className='status'+(error?' error':'')}
async function api(path,options={}){const r=await fetch('/api/'+path,{credentials:'same-origin',...options});let data;try{data=await r.json()}catch{throw Error('ระบบยังไม่พร้อม กรุณาลองใหม่ภายหลัง')}if(!r.ok)throw Error(data.error||'ทำรายการไม่สำเร็จ');return data}
const post=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function row(title,value){const el=document.createElement('div');el.className='row';const name=document.createElement('span'),amount=document.createElement('strong');name.textContent=title;amount.textContent=value;el.append(name,amount);return el}
function updateHistory(){const history=read('rr_order_history',[]);$('orderHistory').replaceChildren(new Option('เลือกรายการ',''));if(Array.isArray(history))for(const id of history.slice(0,50))if(typeof id==='string')$('orderHistory').append(new Option(id,id));if(activeOrder)$('orderHistory').value=activeOrder.id}
function remember(id){const old=read('rr_order_history',[]);save('rr_order_history',[id,...(Array.isArray(old)?old:[]).filter(x=>x!==id)].slice(0,50));save('rr_last_order',id);updateHistory()}
function showCart(){activeOrder=null;$('orderSection').hidden=true;$('cartSection').hidden=false;$('createOrder').disabled=!config.enabled||!selection.length||(selection.some(x=>x.variant)&&!config.calendarReady);$('contactFields').hidden=config.deliveryMode!=='manual';requestId=crypto.randomUUID();updateHistory();
 const walls=selection.filter(x=>!x.variant);
 if(selection.some(x=>x.variant&&(config.calendarPriceSatang!==16800||(x.variant!=='classic'&&!config.variants?.includes(x.variant))))){
 $('createOrder').disabled=true;message('บางรุ่นยังไม่พร้อมขาย กรุณาตรวจตะกร้าอีกครั้ง');return}
 if(walls.length&&(walls.length!==selection.length||walls.some(x=>!config.wallpaperIds?.includes(x.id)))){
  $('createOrder').disabled=true;$('contactFields').hidden=true;
  message('กรุณากลับไปที่ตะกร้า แยกสั่งปฏิทินและเลือกเฉพาะภาพที่เปิดขาย ห้ามโอนเงิน');return;
 }
 if(selection.some(x=>x.variant)&&!config.calendarReady){$('contactFields').hidden=true;message('ปฏิทินอยู่ในตะกร้าแล้ว ยังไม่เปิดรับชำระเงิน กรุณาอย่าโอนเงิน');return}message(config.mode==='owner-test'?'ทดสอบส่วนตัวเจ้าของร้าน · QR เป็นบัญชีจริง ห้ามโอนเงินขณะทดสอบ':config.enabled?'เลือกยืนยันรายการเพื่อรับเลขคำสั่งซื้อและ QR':'ร้านยังไม่เปิดรับชำระเงินจริง กรุณาอย่าโอนเงิน')}
async function refresh(){if(!activeOrder)return;const id=activeOrder.id,order=await api('orders/'+id);if(activeOrder?.id===id)showOrder(order)}
function showOrder(order){
 activeOrder=order;$('cartSection').hidden=true;$('orderSection').hidden=false;$('orderId').textContent='เลขคำสั่งซื้อ '+order.id;$('orderItems').replaceChildren(...order.items.map(x=>row(x.title,money(x.priceSatang))));$('orderTotal').textContent='รวม '+money(order.totalSatang);$('orderStatus').textContent=labels[order.status]||order.status;
 if(order.rejectionReason)$('orderStatus').textContent+=' · '+order.rejectionReason;
 const expired=order.expiresAt<=Date.now()&&order.status!=='review';
 const canPay=config.enabled&&!expired&&['pending','review','rejected'].includes(order.status);
 $('paymentPanel').hidden=!canPay;$('downloadPanel').hidden=order.status!=='paid'||order.deliveryMode==='manual';$('manualDeliveryPanel').hidden=order.status!=='paid'||order.deliveryMode!=='manual';if(order.deliveryMode==='manual'&&order.contact){$('deliveryContact').textContent='ช่องทางรับไฟล์: '+(order.contact.method==='email'?'อีเมล ':'LINE ID ')+order.contact.value;$('manualDeliveryTitle').textContent=order.fulfillment?'ร้านบันทึกว่าส่งไฟล์แล้ว':'ร้านตรวจเงินแล้ว รอส่งไฟล์';$('deliveryNote').textContent=order.fulfillment?order.fulfillment.note+' · '+new Date(order.fulfillment.sentAt).toLocaleString('th-TH'):'รอร้านส่งไฟล์ที่เลือกให้ตามช่องทางข้างต้น'}
 if(canPay){$('paymentQr').src='/api/orders/'+order.id+'/qr';$('payAmount').textContent=money(order.totalSatang);$('recipient').textContent='ชื่อผู้รับ '+config.recipient;$('receiptForm').hidden=order.status==='review'}else $('paymentQr').removeAttribute('src');
 if(expired&&['pending','rejected'].includes(order.status))$('orderStatus').textContent+=' · รายการหมดอายุ หากโอนแล้วให้ติดต่อร้าน ห้ามโอนซ้ำ';
 $('downloadItems').replaceChildren();if(order.status==='paid'&&order.deliveryMode!=='manual')for(const item of order.items){const el=row(item.title,'');const b=document.createElement('button');b.textContent='ดาวน์โหลด JPG';b.onclick=async()=>{b.disabled=true;try{const link=await post('orders/'+order.id+'/downloads',{productId:item.id});const a=document.createElement('a');a.href=link.url;a.download=item.id+'.jpg';document.body.append(a);a.click();a.remove();message('เริ่มดาวน์โหลดแล้ว หากดาวน์โหลดไม่สำเร็จ กดขอลิงก์ใหม่ได้')}catch(e){message(e.message,true)}finally{b.disabled=false}};el.append(b);$('downloadItems').append(el)}
 if(order.status==='paid'&&order.autoWall){
  $('downloadPanel').hidden=false;$('manualDeliveryPanel').hidden=true;
  for(const item of order.items){
   const el=row(item.title,''),link=document.createElement('a');
   link.className='button';link.href='/api/orders/'+order.id+'/wall4k/'+item.id;
   link.download=item.id+'-4K.jpg';link.textContent='ดาวน์โหลด JPG 4K · '+item.id;el.append(link);$('downloadItems').append(el);
  }
  remember(order.id);message('ร้านยืนยันเงินเข้าแล้ว เลือกดาวน์โหลดภาพที่ซื้อได้เลยในเบราว์เซอร์นี้');return;
 }
 if(order.status==='paid'&&order.deliveryMode==='manual'&&order.driveLinks?.length){$('downloadPanel').hidden=false;$('manualDeliveryPanel').hidden=true;for(const item of order.items){const link=order.driveLinks.find(x=>x.productId===item.id);if(!link)continue;const el=row(item.title,'');const a=document.createElement('a');a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';a.className='button';a.textContent='เปิดไฟล์ใน Google Drive ↗';el.append(a);$('downloadItems').append(el)}$('downloadItems').append(Object.assign(document.createElement('p'),{textContent:'เข้าสู่ Google ด้วยอีเมลที่ใช้สั่งซื้อ แล้วกดดาวน์โหลดใน Drive ลิงก์นี้เป็นรายไฟล์ ไม่มีลิงก์โฟลเดอร์คลังสินค้า'}));}
 if(order.status==='paid'&&order.items.some(i=>i.id==='rr-calendar-2570')){
  $('downloadPanel').hidden=false;$('manualDeliveryPanel').hidden=true;
  const tip=document.createElement('p');
  tip.textContent='กดเปิดใช้บนเว็บ หรือดาวน์โหลดไฟล์ HTML แล้วเปิดด้วยเบราว์เซอร์ บันทึกในไฟล์ที่ดาวน์โหลดจะแยกจากบันทึกบนเว็บ';
  $('downloadItems').replaceChildren(tip,...order.items.map(item=>{
   const group=document.createElement('section'), title=document.createElement('strong');
   group.style.cssText='padding:14px 0;border-top:1px solid #c7ac78';
   title.textContent=item.title;
   const open=document.createElement('a'),download=document.createElement('a');
   open.href='/api/orders/'+order.id+'/calendar'+(item.variant?'?variant='+encodeURIComponent(item.variant):'');
   open.textContent='เปิดบนเว็บ';
   download.href=open.href+(item.variant?'&':'?')+'download=1';
   download.download='RuayRuay-2570-'+(item.variant||'calendar')+'.html';
   download.textContent='ดาวน์โหลดไฟล์';
   for(const link of [download,open]){
    link.className='button';link.setAttribute('aria-label',link.textContent+' '+item.title);
    link.style.cssText='display:block;box-sizing:border-box;margin:8px 0;text-align:center;padding:12px;border-radius:12px;text-decoration:none;font-weight:700;'+(link===download?'background:#671e43;color:#fff':'background:#f9eace;color:#522040');
   }
   group.append(title,download,open);return group;
  }));remember(order.id);
  message('ชำระเงินเรียบร้อยแล้ว ดาวน์โหลดได้ทันทีและกลับมาโหลดซ้ำได้จากประวัติคำสั่งซื้อในเบราว์เซอร์เดิม');return;
 }
 remember(order.id);message((order.isTest?'ทดสอบส่วนตัวเจ้าของร้าน · ':'')+(order.status==='paid'?(order.deliveryMode==='manual'?(order.driveLinks?.length?'ร้านเปิดไฟล์ที่ซื้อแล้ว กดเปิด Google Drive ด้านบนได้เลย':order.fulfillment?'ร้านบันทึกว่าส่งไฟล์แล้ว ตรวจช่องทางรับไฟล์ได้เลยครับ':'ร้านยืนยันเงินเข้าแล้ว รอร้านเปิดสิทธิ์ไฟล์ที่ซื้อ'):'ขอบคุณครับ ไฟล์ที่เลือกพร้อมให้ดาวน์โหลดแล้ว'):order.status==='review'?'ร้านได้รับหลักฐานแล้ว เมื่อร้านอนุมัติ ปุ่มรับสินค้าจะปรากฏที่หน้านี้อัตโนมัติ ไม่ต้องโอนซ้ำ':'ติดตามสถานะได้จากหน้านี้'));
}
$('createOrder').onclick=async()=>{if(busy)return;busy=true;$('createOrder').disabled=true;try{if(config.deliveryMode==='manual'&&$('contactMethod').value!=='email')throw Error('กรุณาใช้อีเมลสำหรับกู้สิทธิ์');if(config.deliveryMode==='manual'&&!$('contactValue').reportValidity())return;const order=await post('orders',{...(selection.some(x=>x.variant)?{variants:selection.map(x=>x.variant)}:{}),quotedSatang:selection.reduce((n,p)=>n+p.priceTHB*100,0),productIds:selection.some(x=>x.variant)?['rr-calendar-2570']:selection.map(x=>x.id),requestId,...(config.deliveryMode==='manual'?{contact:{method:$('contactMethod').value,value:$('contactValue').value.trim()}}:{})});showOrder(order)}catch(e){message(e.message,true)}finally{busy=false;$('createOrder').disabled=!config.enabled||!selection.length||(selection.some(x=>x.variant)&&!config.calendarReady)}};
$('receiptForm').onsubmit=async e=>{e.preventDefault();if(busy||!activeOrder)return;const file=$('receiptFile').files[0];if(!file||!['image/jpeg','image/png'].includes(file.type)||file.size>10*1024*1024){message('กรุณาเลือก JPG / PNG ไม่เกิน 10 MB',true);return}busy=true;$('sendReceipt').disabled=true;try{const small=await window.prepareSmallImage(file);await api('orders/'+activeOrder.id+'/receipt',{method:'POST',headers:{'Content-Type':small.type},body:small});$('receiptFile').value='';await refresh()}catch(err){message(err.message,true)}finally{busy=false;$('sendReceipt').disabled=false}};
$('refreshOrder').onclick=()=>refresh().catch(e=>message(e.message,true));$('newOrder').onclick=showCart;$('orderHistory').onchange=async e=>{if(!e.target.value)return;try{showOrder(await api('orders/'+e.target.value))}catch(err){message(err.message,true)}};
async function init(){
 try{const [cfg,catalog]=await Promise.all([api('config'),fetch('/catalog-real.json').then(r=>{if(!r.ok)throw Error('อ่านรายการสินค้าไม่ได้');return r.json()})]);config=cfg;const ids=read('rr_cart',[]);
const names={classic:'มหามงคลครบเครื่อง 2570',dragon:'มังกรทองมีชีวิต',desk:'ตั้งโต๊ะมีชีวิต',memory:'ความทรงจำ'};
const calendars=Object.entries(names).map(([variant,name])=>({id:variant==='classic'?'rr-calendar-2570':'rr-'+variant,variant,name,priceTHB:168}));
catalog.products=catalog.products.filter(p=>!calendars.some(c=>c.id===p.id)).concat(calendars);
selection=catalog.products.filter(x=>Array.isArray(ids)&&ids.includes(x.id));$('cartSummary').replaceChildren(...selection.map(x=>row(x.name,money(x.priceTHB*100))));$('cartTotal').textContent='รวม '+selection.length+' รายการ · '+money(selection.reduce((n,x)=>n+x.priceTHB*100,0));showCart();const last=read('rr_last_order',null);if(last&&!new URLSearchParams(location.search).has('new')){try{showOrder(await api('orders/'+last))}catch(e){message(e.message,true)}}}catch(e){message(e.message,true)}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy&&activeOrder?.status==='review')refresh().catch(()=>{})});
setInterval(()=>{if(!document.hidden&&!busy&&(activeOrder?.status==='review'||(activeOrder?.status==='paid'&&!activeOrder.autoWall&&!activeOrder?.driveLinks?.length&&!activeOrder.items.some(i=>i.id==='rr-calendar-2570'))))refresh().catch(()=>{})},15000);init();

$('contactMethod').onchange=()=>{const line=$('contactMethod').value==='line';$('contactValue').type=line?'text':'email';$('contactValue').placeholder=line?'LINE ID ที่เปิดให้ค้นหาได้':'you@example.com';$('contactValue').autocomplete=line?'off':'email';$('contactValue').value=''};

// New orders use email so Drive can restrict file access to that buyer.
const lineOption=$('contactMethod').querySelector('option[value="line"]');if(lineOption)lineOption.remove();

$('restore').onsubmit=async e=>{
 e.preventDefault();
 const id=$('restoreOrder').value.trim();
 try{
  await post('recover',{id,code:$('restoreCode').value.trim()});
  $('restoreCode').value='';showOrder(await api('orders/'+id));$('orderSection').scrollIntoView();
 }catch(err){message(err.message,true);$('globalMessage').scrollIntoView()}
};
