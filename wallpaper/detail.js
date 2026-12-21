'use strict';
const buy=document.querySelector('button[data-id]'),sku=buy.dataset.id,msg=document.getElementById('msg');
fetch('/api/config',{cache:'no-store'}).then(r=>r.json()).then(c=>{
 if(c.enabled&&c.wallpaperIds?.includes(sku)&&c.autoWallIds?.includes(sku))buy.disabled=false;
 else buy.textContent='ยังไม่พร้อมจำหน่าย';
}).catch(()=>{buy.textContent='กรุณาตรวจสอบที่หน้าร้าน'});
buy.onclick=()=>{
 try{
  const ids=JSON.parse(localStorage.getItem('rr_cart')||'[]');
  if(!Array.isArray(ids)||ids.includes('rr-calendar-2570')){msg.textContent='กรุณาจัดการตะกร้าเดิมที่หน้าร้านก่อน ปฏิทินและวอลเปเปอร์ต้องแยกคำสั่งซื้อ';return}
  localStorage.setItem('rr_cart',JSON.stringify([...new Set([...ids,sku])]));
  location.assign('/checkout?new=1');
 }catch{msg.textContent='กรุณาเปิดพื้นที่จัดเก็บของเบราว์เซอร์หรือสั่งจากหน้าร้าน'}
};