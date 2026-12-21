'use strict';
// Keep the established catalog, preview dialog and cart; only replace the checkout entry point.
window.startCheckout=function(){if(!cart.length)return;save();location.assign('/checkout.html?new=1')};
const checkoutButton=document.getElementById('checkout');if(checkoutButton)checkoutButton.textContent='ดำเนินการสั่งซื้อ';
fetch('/api/config',{credentials:'same-origin',cache:'no-store'}).then(r=>r.json()).then(config=>{if(config.enabled&&config.calendarReady){const tag=document.getElementById('rr70state');if(tag)tag.textContent='ชำระด้วย QR • ร้านตรวจยอดก่อนเปิดปฏิทินในหน้าคำสั่งซื้อ'}if(config.enabled){
 for(const id of config.wallpaperIds||[])wallIds.add(id);
 render();
 const notice=document.querySelector('.test-notice');if(notice)notice.textContent=config.mode==='owner-test'?'ทดสอบส่วนตัวเจ้าของร้าน · ยังไม่เปิดขายต่อสาธารณะ · QR เป็นบัญชีรับเงินจริง':wallIds.size?'วอลเปเปอร์เปิดขาย '+wallIds.size+' ภาพ · ภาพละ 9 บาท · ดาวน์โหลดจากหน้าคำสั่งซื้อหลังอนุมัติ':'เปิดขายเฉพาะปฏิทิน 2570 ราคา 168 บาท · วอลเปเปอร์ยังไม่เปิดขาย';}}).catch(()=>{});

// Decorative effects load separately, without changing order or payment behavior.
const sacredEffects=document.createElement('script');sacredEffects.src='/sacred-effects.js?v=1';sacredEffects.defer=true;document.head.append(sacredEffects);

;(()=>{
const root=document.getElementById('livingStore').attachShadow({mode:'open'});
root.innerHTML=`<style>
*{box-sizing:border-box}:host{display:block;margin:0;background:#f1ece3;color:#32252c;font:18px/1.45 Tahoma,serif}button,select{font:inherit;cursor:pointer;color:inherit}header{text-align:center;padding:24px 10px 8px}h1{margin:3px;font-size:29px}select,header button{border:1px solid #b5a38a;padding:7px 14px;border-radius:25px;background:#fffaf3;margin:4px;font-size:16px}main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px;width:min(100%,900px);margin:auto;padding:20px}article{overflow:hidden;isolation:isolate;position:relative;text-align:center;display:flex;flex-direction:column;padding:20px 24px 24px;border-radius:26px;color:#ffedca;box-shadow:0 7px 14px #34230021}
.top,footer{display:flex;align-items:center;justify-content:space-between;gap:6px;z-index:2}.top{height:28px;font:600 13px Georgia;letter-spacing:2.2px}.top span{font:700 16px RR;letter-spacing:0;padding:2px 12px;border:1px solid #ccad71aa;border-radius:25px}
.art{height:304px;position:relative;display:grid;place-items:center;margin:8px 0 5px}
img{display:block;height:276px;max-width:92%;object-fit:contain;filter:drop-shadow(0 14px 13px #11050666);z-index:1}
h2{font-size:30px;line-height:1.24;margin:4px 0 5px}p{margin:0 0 18px;font-size:17px}footer{margin-top:auto;padding-top:13px;border-top:1px solid #be9b694f}strong{font:normal 38px/1 Georgia}small{font:17px RR}footer button{font-weight:700;border:0;border-radius:13px;min-height:48px;flex:0 1 56%;background:linear-gradient(110deg,#d69c48,#fff2b4 55%,#e6b65f);color:#352011;display:flex;align-items:center;justify-content:center;gap:10px;box-shadow:0 3px 0 #99702e}button:hover{filter:brightness(1.07)}button:focus-visible{outline:3px solid #6498de}footer svg{width:23px}.a{background:radial-gradient(ellipse at 50% 28%,#357363,#093d35 52%,#052e29)}.a:after,.b:after{content:'';position:absolute;inset:8px;pointer-events:none;border:1px solid #e5c17988;border-radius:19px}
.a .art:before{content:'';position:absolute;width:84%;height:96%;border:1px solid #dfc38191;border-radius:50% 50% 10px 10px;background:repeating-conic-gradient(from 0deg at 50% 80%,#ffda8610 0deg 2deg,transparent 2deg 6deg);mask-image:linear-gradient(black,transparent 96%)}.a .art:after{content:'✧';position:absolute;left:5%;font-size:42px;color:#e1ba74;text-shadow:285px 42px 0 #e1ba74,260px -100px 0 #e1ba74}
.b{background:radial-gradient(circle at 50% 36%,#a83536,#570e1e 53%,#30091a)}.b .art:before{content:'';position:absolute;width:275px;height:275px;border-radius:50%;border:1px solid #eac278;box-shadow:0 0 0 6px #8c362f,0 0 0 7px #d1a068,0 0 0 19px #f3c2700d;background:repeating-conic-gradient(#f9ca711c 0deg 1deg,transparent 1deg 7.5deg)}.b img{transform:rotate(-5deg);border-radius:6px}.b h2{color:#ffda8b}.b footer button{border-radius:30px}.b .top:before{content:'◆';color:#f7d282;order:1}.b .top span{order:2}
.c{background:linear-gradient(160deg,#132e49,#071827 70%);color:#fff8e7}.c .art:before{content:'';position:absolute;inset:-5px -24px;background:linear-gradient(0deg,#0c1e2d,transparent 50%,#102a4166),var(--img) center 70%/cover;opacity:.57;filter:blur(4px);mask-image:linear-gradient(transparent,black 26%,black 70%,transparent)}.c img{border:4px solid #061421;border-radius:21px;box-shadow:0 0 0 1px #e6c798}.c h2,.c p{text-align:left}.c footer button{background:#f8e8c4;box-shadow:none}.c .top{color:#efcc90}
.d{background:radial-gradient(ellipse at top,#fffaf0,#f1d9be);color:#632538;border:1px solid #c99571}.d .art:before{content:'';position:absolute;inset:7% 12%;background:repeating-linear-gradient(0deg,#fdf4db 0 19px,#e3c4ab 20px 21px);transform:rotate(-9deg);box-shadow:0 6px 12px #a0654844;border:1px solid #e4c195}.d img{transform:rotate(4deg);filter:drop-shadow(0 10px 8px #6d263445)}.d footer button{background:#842b44;color:#fff2cf;box-shadow:0 3px 0 #5e1326}.d .art:after{content:'✿';font-size:50px;position:absolute;right:4%;bottom:4%;color:#ad475b;z-index:2;text-shadow:2px 2px #f8dba5}.d .top{letter-spacing:1.8px}
aside{text-align:center;margin:0 12px 26px;font-size:16px}#msg:not(:empty){position:fixed;bottom:15px;width:min(90%,470px);left:50%;transform:translateX(-50%);background:#292025;color:white;border-radius:20px;padding:14px;z-index:5;text-align:center}
@media(max-width:700px){main{grid-template-columns:1fr;max-width:460px;padding:14px}article{padding:19px 20px 22px}.art{height:283px}img{height:250px}h2{font-size:26px}p{font-size:16px}.top{font-size:11px}footer button{font-size:16px}strong{font-size:33px}}
footer button:disabled{cursor:default;opacity:.82}header a{color:inherit;display:inline-block;margin:6px}header p{margin:5px} @media(min-width:1300px){main{grid-template-columns:repeat(4,minmax(0,1fr));width:100%;max-width:1600px;gap:14px}article{padding:18px 14px}}</style><header><h1>ปฏิทินรวยรวย ๒๕๗๐</h1><p>ซื้อครั้งเดียว ใช้ตลอดปี • เลือกได้ถึง 4 รุ่น • จ่ายครั้งเดียว ส่งสลิปเดียว</p><a href="/calendar2570/?v=7">ลองมหามงคลฟรี 7 วัน</a><button id=motion></button><a href="/checkout">เปิดสินค้าที่ซื้อแล้ว</a></header><main></main>`;
let available=[];
const items=[['มหามงคลครบเครื่อง','ดูวันพระ อ่านดวง จดนัดและรายรับรายจ่าย'],['มังกรทองมีชีวิต','มังกรขยับ แสงทองระยิบ ฉีกใบได้ด้วยปลายนิ้ว'],['ตั้งโต๊ะมีชีวิต','นาฬิกาเต็มจอ เรือไหวเบา ๆ กลางแสงเย็น'],['ความทรงจำ','จดเรื่องราว เก็บรูปและเสียงในสมุดดอกไม้']]
const urls=[0,1,2,3].map(i=>'/designs/'+i+'.webp'),stills=urls.map(u=>u.replace('.webp','s.webp')),selector={value:-1},motion=root.querySelector('#motion');
let pause=matchMedia('(prefers-reduced-motion:reduce)').matches;
function show(){
motion.textContent=pause?'เล่นภาพ':'พักภาพ'
root.querySelector('main').innerHTML=items.map((_,i)=>{
let k=selector.value<0?i:+selector.value,[name,desc]=items[k],url=pause?stills[k]:urls[k]
return `<article class="${'abcd'[i]}"><div class=top>RUAYRUAY • 2570 <span>แบบ ${i+1}</span></div><div class=art><img alt="${name}" src="${url}"></div><h2>${name}</h2><p>${desc}</p><footer><div><strong>168</strong> <small>บาท</small></div><button data-k="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3H5L8 16H19L22 7H6M11 10H17M14 7V13"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/></svg>ใส่ตะกร้า</button></footer></article>`
}).join('')
root.querySelector('.c').style.setProperty('--img','url('+stills[selector.value<0?2:+selector.value]+')')

root.querySelectorAll('footer button').forEach((b,i)=>{
const model=['classic','dragon','desk','memory'][i];
if(!available.includes(model)){b.disabled=true;b.textContent='ยังไม่เปิดขาย'}
else b.onclick=()=>add(i?'rr-'+model:rrSku)
})
}
motion.onclick=()=>{pause=!pause;show()};show();
fetch('/api/config',{cache:'no-store'}).then(r=>r.json()).then(c=>{
if(c.enabled&&c.calendarReady&&c.calendarPriceSatang===16800){available=['classic',...(c.variants||[])];show()}
}).catch(()=>{})
})();
