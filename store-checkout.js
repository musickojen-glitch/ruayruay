'use strict';
// Keep the established catalog, preview dialog and cart; only replace the checkout entry point.
window.startCheckout=function(){if(!cart.length)return;save();location.assign('/checkout.html?new=1')};
const checkoutButton=document.getElementById('checkout');if(checkoutButton)checkoutButton.textContent='ดำเนินการสั่งซื้อ';
fetch('/api/config',{credentials:'same-origin',cache:'no-store'}).then(r=>r.json()).then(config=>{if(config.enabled&&config.calendarReady){const tag=document.getElementById('rr70state');if(tag)tag.textContent='ชำระด้วย QR • ร้านตรวจยอดก่อนเปิดปฏิทินในหน้าคำสั่งซื้อ'}if(config.enabled){
 for(const id of config.wallpaperIds||[])wallIds.add(id);
 render();
 const notice=document.querySelector('.test-notice');if(notice)notice.textContent=config.mode==='owner-test'?'ทดสอบส่วนตัวเจ้าของร้าน · ยังไม่เปิดขายต่อสาธารณะ · QR เป็นบัญชีรับเงินจริง':wallIds.size?'วอลเปเปอร์เปิดขาย '+wallIds.size+' ภาพ · ภาพละ 9 บาท · ร้านแชร์ผ่าน Google Drive หลังตรวจยอด':'เปิดขายเฉพาะปฏิทิน 2570 ราคา 168 บาท · วอลเปเปอร์ยังไม่เปิดขาย';}}).catch(()=>{});

// Decorative effects load separately, without changing order or payment behavior.
const sacredEffects=document.createElement('script');sacredEffects.src='/sacred-effects.js?v=1';sacredEffects.defer=true;document.head.append(sacredEffects);
