'use strict';
(() => {
 const field=document.getElementById('ownerBook'),status=document.getElementById('localStatus')
 field.addEventListener('change',async()=>{
  const f=field.files[0];field.value='';if(!f)return
  status.textContent='ตรวจรุ่นไฟล์ในเครื่อง…'
  try{
   if(f.size!==2507438)throw Error()
   const data=await f.arrayBuffer()
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')
   if(hash!=='689b5d4128727e7beb936167c0db202d9302a1ad3f958893ad0782dad8ec54f2')throw Error()
   const link=URL.createObjectURL(new Blob([data],{type:'text/html;charset=UTF-8'}))
   status.textContent='กำลังเปิดฉบับเจ้าของในเครื่อง'
   location.assign(link)
  }catch{status.textContent='ไฟล์ไม่ตรงรุ่น กรุณาเลือก RuayRuay-Mobile-2570.html ที่ดาวน์โหลดไว้'}
 })
})()
