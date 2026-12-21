'use strict';
(() => {
 const field=document.getElementById('ownerBook'),status=document.getElementById('localStatus')
 field.addEventListener('change',async()=>{
  const f=field.files[0];field.value='';if(!f)return
  status.textContent='ตรวจรุ่นไฟล์ในเครื่อง…'
  try{
   if(![2507438,2567016,2509115].includes(f.size))throw Error()
   const data=await f.arrayBuffer()
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')
   if(hash!=='1d89f039f005dfc7cb79fe1790c8582858ffc608691f14f8e34eaa0562808fbb'&&hash!=='3a97f328f0c7d0a9330ac10f8224a6a422dfb2d3f228bb72926140ff0704ebe0'&&hash!=='689b5d4128727e7beb936167c0db202d9302a1ad3f958893ad0782dad8ec54f2')throw Error()
   const link=URL.createObjectURL(new Blob([data],{type:'text/html;charset=UTF-8'}))
   status.textContent='กำลังเปิดฉบับเจ้าของในเครื่อง'
   location.assign(link)
  }catch{status.textContent='ไฟล์ไม่ตรงรุ่น กรุณาเลือก RuayRuay-ThaiChinese-2570.html ที่ดาวน์โหลดไว้'}
 })
})()
