'use strict';
(() => {
 const field=document.getElementById('ownerBook'),status=document.getElementById('localStatus')
 field.addEventListener('change',async()=>{
  const f=field.files[0];field.value='';if(!f)return
  status.textContent='ตรวจรุ่นไฟล์ในเครื่อง…'
  try{
   if(f.size!==2567210)throw Error()
   const data=await f.arrayBuffer()
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')
   if(hash!=='c285f3d13221d433a9b8bfd18c9793c9c4460c1bfd6c9d888fe89de803a7a62b')throw Error()
   const link=URL.createObjectURL(new Blob([data],{type:'text/html;charset=UTF-8'}))
   status.textContent='กำลังเปิดฉบับเจ้าของในเครื่อง'
   location.assign(link)
  }catch{status.textContent='ไฟล์ไม่ตรงรุ่น กรุณาเลือก RuayRuay-Premium-Thai-2570.html ที่ดาวน์โหลดไว้'}
 })
})()
