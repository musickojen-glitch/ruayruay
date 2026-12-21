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
*{box-sizing:border-box}
:host{display:block;background:#190416;color:#ffe9b0;font:17px/1.55 Tahoma,sans-serif}
header{text-align:center;padding:18px 10px 12px;background:radial-gradient(ellipse at top,#581d39,transparent 75%)}
h1,h2,p{margin:0 0 6px}h1{font-size:clamp(23px,3vw,32px);color:#ffdc7a}
a,button{font:inherit;cursor:pointer;color:inherit;touch-action:manipulation}
header a,header button,dialog button{display:inline-block;background:#38132b;border:1px solid #d6a35a;border-radius:24px;margin:4px;padding:7px 13px;font-size:15px;text-decoration:none}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));max-width:1122px;margin:auto;padding:0 0 16px}
article{position:relative;aspect-ratio:561/701;isolation:isolate;overflow:hidden;background:#24091c;border-radius:7%}
.cover{position:absolute;width:200%;height:200%;max-width:none;top:0;left:0;pointer-events:none}
article:nth-child(even) .cover{left:-100%}
article:nth-child(n+3) .cover{top:-100%}
article button{position:absolute;top:85%;height:12%;min-height:42px;width:36%;border:none;background:transparent;border-radius:24px;left:14%;padding:0;color:transparent;z-index:3}
article button.buy{left:51%}
article button:hover,article button:focus-visible{box-shadow:inset 0 0 20px #ffed9066,0 0 10px #ffde82;outline:2px solid #fffaaf}
article button:active{background:#42130e40}
article .buy:disabled{background:#351719;color:#fff2ce;font-size:clamp(13px,2vw,18px);cursor:default}
article h2{position:absolute;top:22%;text-align:center;width:100%;font-size:20px;z-index:-1}
article.missing button{background:#ffe599;color:#390b19}
article.missing .cover{display:none}
i{pointer-events:none;position:absolute;width:5%;aspect-ratio:1;left:var(--x);top:var(--y);background:radial-gradient(circle,#fff 5%,#fff299 28%,#ffaf1c 72%);clip-path:polygon(50% 0,57% 40%,100% 50%,57% 57%,50% 100%,42% 57%,0% 50%,42% 40%);opacity:0}
main.play i{animation:twinkle 4.7s var(--delay) infinite ease-in-out}
main.play article:after{content:'';position:absolute;inset:23% 4% 28%;pointer-events:none;background:linear-gradient(115deg,transparent 35%,#ffecac29,transparent 65%);mix-blend-mode:screen;animation:light 10s var(--start) infinite;mask-image:linear-gradient(transparent,black 25%,black 75%,transparent)}
@keyframes twinkle{0%,42%,100%{opacity:0;transform:translateY(6px) scale(.25)}20%{opacity:1;transform:translateY(-3px) scale(1) rotate(35deg)}}
@keyframes light{0%,60%{transform:translateX(-100%)}100%{transform:translateX(100%)}}
dialog{width:min(94vw,540px);max-height:94dvh;text-align:center;background:#240d22;color:#fff0c4;border:1px solid #f1c376;border-radius:22px;padding:16px}
dialog::backdrop{background:#110614de}
dialog img{display:block;margin:8px auto;max-width:100%;height:53dvh;object-fit:contain}
@media(max-width:700px){main{grid-template-columns:1fr;max-width:561px}header{font-size:15px}header a,header button{font-size:14px;padding:6px 10px}}
</style>
<header><h1>ปฏิทินรวยรวย ๒๕๗๐</h1><p>ซื้อครั้งเดียว ใช้ตลอดปี • เลือกได้ถึง 4 รุ่น • จ่ายครั้งเดียว ส่งสลิปเดียว</p><a href="/calendar2570/?v=7">ลองมหามงคลฟรี 7 วัน</a><button id=motion></button><a href="/checkout">เปิดสินค้าที่ซื้อแล้ว</a></header><main></main>`;
let available=[];
const items=[['มหามงคลครบเครื่อง','ดูวันพระ อ่านดวง จดนัดและรายรับรายจ่าย'],['มังกรทองมีชีวิต','มังกรขยับ แสงทองระยิบ ฉีกใบได้ด้วยปลายนิ้ว'],['ตั้งโต๊ะมีชีวิต','นาฬิกาเต็มจอ เรือไหวเบา ๆ กลางแสงเย็น'],['ความทรงจำ','จดเรื่องราว เก็บรูปและเสียงในสมุดดอกไม้']]
const models=['classic','dragon','desk','memory'], motion=root.querySelector('#motion'), grid=root.querySelector('main')
const preview=document.createElement('dialog')
preview.setAttribute('aria-labelledby','rr-title')
preview.innerHTML='<h2 id="rr-title"></h2><p></p><img><button type="button">ปิดตัวอย่าง</button>'
root.append(preview)
preview.querySelector('button').onclick=()=>preview.close()
preview.onclick=e=>{if(e.target===preview && (e.clientX<preview.getBoundingClientRect().left||e.clientX>preview.getBoundingClientRect().right))preview.close()}
let pause=matchMedia('(prefers-reduced-motion:reduce)').matches
function animate(){
 motion.textContent=pause?'เล่นภาพ':'พักภาพ'
 grid.classList.toggle('play',!pause&&!preview.open)
}
motion.onclick=()=>{pause=!pause;animate()}
preview.onclose=()=>{preview.querySelector('img').removeAttribute('src');animate()}
grid.innerHTML=items.map(([name],k)=>`<article style="--start:-${k*2.2}s">
<h2>${name} · 168 บาท</h2><img class="cover" src="/rr-gold.webp" alt="" width="1122" height="1402">
${[[12,32],[76,41],[25,64],[87,70],[54,27],[40,49]].map(([x,y],j)=>`<i aria-hidden="true" style="--x:${x}%;--y:${y}%;--delay:-${(j*.79+k*.54).toFixed(2)}s"></i>`).join('')}
<button type="button" aria-label="ดูตัวอย่าง ${name}">ดูตัวอย่าง</button>
<button type="button" class="buy" data-k="${k}" aria-label="สั่งซื้อ ${name} 168 บาท" disabled>กำลังตรวจสอบ</button></article>`).join('')
grid.querySelectorAll('article').forEach((card,k)=>{
 const img=card.querySelector('.cover')
 img.onerror=()=>card.classList.add('missing')
 if(img.complete&&!img.naturalWidth)img.onerror()
 card.querySelector('button').onclick=()=>{
  const [name,description]=items[k]
  preview.querySelector('h2').textContent=name+' · 168 บาท'
  preview.querySelector('p').textContent=description
  const image=preview.querySelector('img')
  image.alt=name
  image.src='/designs/'+k+(pause?'s':'')+'.webp'
  preview.showModal();animate()
 }
 card.querySelector('.buy').onclick=()=>{if(available.includes(models[k]))add(k?'rr-'+models[k]:rrSku)}
})
function show(){
 grid.querySelectorAll('.buy').forEach((button,k)=>{
  button.disabled=!available.includes(models[k])
  button.textContent=button.disabled?'ยังไม่เปิดขาย':'สั่งซื้อ'
 })
}
animate()
fetch('/api/config',{cache:'no-store'}).then(r=>r.json()).then(c=>{
if(c.enabled&&c.calendarReady&&c.calendarPriceSatang===16800){available=['classic',...(c.variants||[])];show()}
else show()}).catch(show)
})();
