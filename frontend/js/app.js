const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
let me=JSON.parse(sessionStorage.getItem('me')||'null'),timer,scanner,busy=false,lastMy='',toastTimer;
let selectedSlot={id:'',num:''},selectedModalType='Car',myBookings=[],popupExpiry=null;

const say=t=>{
  $('msg').textContent=t;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('msg').textContent='',3500);
};

function formatRemaining(expiresAt){
  if(!expiresAt)return '';
  const diff=Math.max(0,Math.floor((new Date(expiresAt).getTime()-Date.now())/1000));
  const capped=Math.min(1799,diff); // Always display < 30:00 (max 29:59)
  const m=String(Math.floor(capped/60)).padStart(2,'0');
  const s=String(capped%60).padStart(2,'0');
  return `${m}:${s}`;
}

function updateCountdowns(){
  document.querySelectorAll('[data-expires]').forEach(el=>{
    const rem=formatRemaining(el.dataset.expires);
    el.textContent=el.dataset.prefix?`${el.dataset.prefix}${rem}`:rem;
  });
  if(popupExpiry&&!$('popupOverlay').hidden){
    const el=$('popupTimerVal');
    if(el)el.textContent=`⏱ Held for ${formatRemaining(popupExpiry)}`;
  }
}
setInterval(updateCountdowns,1000);

function showPopup({title='Done',message='',type='success',html='',greet=false,expiresAt=null}){
  const card=$('popupCard');
  card.className=`popup-card is-${type}${greet?' is-greet':''}`;
  $('popupIcon').textContent=type==='error'?'!':type==='info'?'i':greet?'🎉':'✓';
  $('popupTitle').textContent=title;
  $('popupBody').innerHTML=html||`<p>${esc(message)}</p>`;
  popupExpiry=expiresAt;
  $('popupOverlay').hidden=false;
  updateCountdowns();
  $('popupClose').focus();
}

function closePopup(){
  $('popupOverlay').hidden=true;
  popupExpiry=null;
}

$('popupClose').onclick=closePopup;
$('popupOverlay').onclick=e=>{if(e.target===$('popupOverlay'))closePopup()};

function openBookModal(slotId,slotNum){
  selectedSlot={id:slotId,num:slotNum};
  selectedModalType='Car';
  $('bookModalSlotBadge').textContent=`Slot ${slotNum}`;
  $('bookModalTitle').textContent=`Book Slot ${slotNum}`;
  $('modalVehicle').value='';
  document.querySelectorAll('#modalTypePills .type-pill').forEach(p=>p.classList.toggle('active',p.dataset.vtype==='Car'));
  $('bookModalOverlay').hidden=false;
  setTimeout(()=>$('modalVehicle').focus(),60);
}

function closeBookModal(){
  $('bookModalOverlay').hidden=true;
}

$('bookModalClose').onclick=closeBookModal;
$('bookModalCancel').onclick=closeBookModal;
$('bookModalOverlay').onclick=e=>{if(e.target===$('bookModalOverlay'))closeBookModal()};

document.querySelectorAll('#modalTypePills .type-pill').forEach(btn=>{
  btn.onclick=()=>{
    selectedModalType=btn.dataset.vtype;
    document.querySelectorAll('#modalTypePills .type-pill').forEach(p=>p.classList.toggle('active',p===btn));
  };
});

document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(!$('bookModalOverlay').hidden)closeBookModal();
    else if(!$('popupOverlay').hidden)closePopup();
  }
});

function setAuthTab(tab){
  const isSignin=tab==='signin';
  $('signinPane').hidden=!isSignin;
  $('registerPane').hidden=isSignin;
  document.querySelectorAll('.auth-tab').forEach(b=>b.classList.toggle('active',b.dataset.authTab===tab));
}
document.querySelectorAll('.auth-tab').forEach(b=>b.onclick=()=>setAuthTab(b.dataset.authTab));

async function api(url,body){
  const help='Server not reached. Run "npm start" and open http://localhost:3000 (not Live Server or the HTML file).';
  let r,d;
  try{
    r=await fetch('/api/'+url,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:me?.token||''},body:body&&JSON.stringify(body)});
    d=await r.json();
  }catch{throw new Error(help+(r?' (status '+r.status+')':''))}
  if(!r.ok){if(r.status===401&&me)logout();throw new Error(d.error)}
  return d;
}

const run=(fn,btn)=>async()=>{
  if(btn)btn.disabled=true;
  try{await fn()}
  catch(e){showPopup({title:'Action Failed',message:e.message,type:'error'})}
  finally{if(btn)btn.disabled=false}
};

function logout(){sessionStorage.clear();location.reload()}

function getExpiryIso(b){
  if(b?.expires_at)return b.expires_at;
  if(b?.created_at)return new Date(new Date(b.created_at).getTime()+1800000).toISOString();
  return new Date(Date.now()+1799000).toISOString();
}

async function completeBooking({slotId,slotNum,vehicle,type}){
  const cleanVeh=vehicle.trim().toUpperCase();
  await api('book',{slotId,vehicle:cleanVeh,type});
  await refresh();
  const latest=myBookings.find(r=>r.status==='RESERVED'&&r.slot_number===slotNum)||myBookings[0];
  const exp=getExpiryIso(latest);
  showPopup({
    title:`Slot ${slotNum} Booked!`,
    type:'success',
    greet:true,
    expiresAt:exp,
    html:`
      <p>Hello <b>${esc(me.name)}</b>! Slot <b>${esc(slotNum)}</b> is booked for <b>${esc(cleanVeh)}</b>.</p>
      <div class="popup-timer-pill" id="popupTimerVal">⏱ Held for ${formatRemaining(exp)}</div>
      ${latest?.qr?`<div class="popup-qr"><img src="${latest.qr}" alt="Booking QR"><span class="qr-code-text">${esc(latest.qr_token)}</span></div>`:''}
    `
  });
}

async function refresh(){
  const slots=await api('slots'),count=s=>slots.filter(x=>x.status===s).length;
  if(me.role==='driver'){
    myBookings=await api('my');
    const reservedBySlot=new Map(myBookings.filter(b=>b.status==='RESERVED').map(b=>[b.slot_number,b]));
    $('slots').innerHTML=slots.map(s=>{
      const mine=reservedBySlot.get(s.slot_number);
      if(mine){
        const exp=getExpiryIso(mine);
        return `<div class="slot MY_BOOKED" data-slot-id="${s.slot_id}" data-slot-num="${esc(s.slot_number)}" data-slot-status="BOOKED">
          <b>${esc(s.slot_number)}</b>
          <span class="slot-status">BOOKED</span>
          <span class="slot-timer" data-expires="${esc(exp)}" data-prefix="⏱ ">⏱ ${formatRemaining(exp)}</span>
        </div>`;
      }
      return `<div class="slot ${s.status}" data-slot-id="${s.slot_id}" data-slot-num="${esc(s.slot_number)}" data-slot-status="${s.status}">
        <b>${esc(s.slot_number)}</b>
        <span class="slot-status">${s.status}</span>
      </div>`;
    }).join('');

    const keep=$('slot').value;
    $('slot').innerHTML=slots.filter(s=>s.status==='AVAILABLE').map(s=>`<option value="${s.slot_id}">${esc(s.slot_number)}</option>`).join('')||'<option value="">No slots available</option>';
    if([...$('slot').options].some(o=>o.value===keep))$('slot').value=keep;

    const html=myBookings.map(b=>`
      <div class="booking-card">
        <div class="booking-top">
          <span class="booking-title">Slot ${esc(b.slot_number)} · ${esc(b.vehicle_number)}</span>
          <span class="status-pill ${esc(b.status)}">${b.status==='RESERVED'?'BOOKED':esc(b.status)}</span>
        </div>
        ${b.status==='RESERVED'?`<div class="booking-timer-row"><span>Hold expires in</span><span class="booking-timer-val" data-expires="${esc(getExpiryIso(b))}">${formatRemaining(getExpiryIso(b))}</span></div>`:''}
        ${b.amount?`<div>Fee: <b>₹${esc(b.amount)}</b> (${esc(b.payment_status)})</div>`:''}
        ${b.qr?`<div class="booking-qr"><img src="${b.qr}" alt="QR code"><span class="qr-code-text">${esc(b.qr_token)}</span></div>`:''}
        ${b.status==='RESERVED'?`<button type="button" class="btn-danger" data-cancel="${b.booking_id}">Cancel Booking</button>`:''}
      </div>`).join('')||'<p class="empty-state">No bookings yet</p>';
    if(html!==lastMy)$('my').innerHTML=lastMy=html;
  }else{
    $('slots').innerHTML=slots.map(s=>`<div class="slot ${s.status}" data-slot-id="${s.slot_id}" data-slot-num="${esc(s.slot_number)}" data-slot-status="${s.status}"><b>${esc(s.slot_number)}</b><span class="slot-status">${s.status}</span></div>`).join('');
  }

  $('stats').innerHTML=[['Total',slots.length],['Available',count('AVAILABLE')],['Reserved',count('RESERVED')],['Occupied',count('OCCUPIED')]].map(([k,v])=>`<div class="stat">${k}<b>${v}</b></div>`).join('');

  if(me.role!=='driver'){
    const d=await api('dashboard'),used=count('OCCUPIED'),pct=slots.length?Math.round(used*100/slots.length):0;
    $('stats').innerHTML+=`<div class="stat">Paid today<b>₹${d.revenue}</b></div>`;
    $('pct').textContent=pct+'%';$('donut').style.background=`conic-gradient(#ef4444 ${pct}%,#22c55e 0)`;
    $('types').textContent=d.types.map(t=>`${t.type}: ${t.n}`).join(' · ')||'No vehicles parked';
    const time=t=>t?new Date(t).toLocaleString():'-';
    $('hist').innerHTML='<tr><th>Vehicle<th>Slot<th>Status<th>Entry<th>Exit<th>Payment<th>Action</tr>'+d.bookings.map(b=>`<tr><td>${esc(b.vehicle_number)}<td>${esc(b.slot_number)}<td>${esc(b.status)}<td>${time(b.start_time)}<td>${time(b.end_time)}<td>${b.amount?`₹${esc(b.amount)} ${esc(b.payment_status)}`:'-'}<td>${b.payment_status==='PENDING'?`<button type="button" data-pay="${b.booking_id}">Mark paid</button>`:''}${b.status==='RESERVED'&&me.role==='admin'?`<button type="button" class="btn-danger" data-cancel="${b.booking_id}">Cancel</button>`:''}</tr>`).join('');
    $('users').innerHTML='<tr><th>Name<th>Email<th>Phone<th>Role</tr>'+d.users.map(u=>`<tr><td>${esc(u.name)}<td>${esc(u.email)}<td>${esc(u.phone||'-')}<td>${esc(u.role)}</tr>`).join('');
  }
  updateCountdowns();
}

async function scan(code){
  if(busy)return;busy=true;
  try{
    const res=await api('scan',{code,action:$('action').value});
    $('code').value='';
    await refresh();
    showPopup({title:$('action').value==='entry'?'Entry Recorded':'Exit Recorded',message:res.message,type:'success',greet:true});
  }
  catch(e){showPopup({title:'Scan Rejected',message:e.message,type:'error'})}
  setTimeout(()=>busy=false,3000);
}

$('loginBtn').onclick=run(async()=>{
  me=await api('login',{email:$('le').value.trim(),password:$('lp').value});
  sessionStorage.setItem('me',JSON.stringify(me));
  start();
  showPopup({title:`Welcome, ${me.name}!`,message:`Signed in as ${me.role}. Tap any green slot to book.`,type:'success',greet:true});
},$('loginBtn'));

$('regBtn').onclick=run(async()=>{
  const name=$('rn').value.trim(),email=$('re').value.trim();
  await api('register',{name,email,phone:$('rph').value,password:$('rp').value});
  $('rn').value='';$('re').value='';$('rph').value='';$('rp').value='';
  $('le').value=email;
  setAuthTab('signin');
  showPopup({title:'Account Created!',message:`Welcome ${name||'Driver'}! Your account is ready. Please sign in.`,type:'success',greet:true});
},$('regBtn'));

$('bookModalSubmit').onclick=run(async()=>{
  await completeBooking({
    slotId:selectedSlot.id,
    slotNum:selectedSlot.num,
    vehicle:$('modalVehicle').value,
    type:selectedModalType
  });
  closeBookModal();
},$('bookModalSubmit'));

$('bookBtn').onclick=run(async()=>{
  const slotSel=$('slot'),slotNum=slotSel.options[slotSel.selectedIndex]?.text||'';
  await completeBooking({
    slotId:slotSel.value,
    slotNum,
    vehicle:$('vehicle').value,
    type:$('type').value
  });
  $('vehicle').value='';
},$('bookBtn'));

$('slotBtn').onclick=run(async()=>{
  const num=$('newSlot').value.trim().toUpperCase();
  await api('slots',{number:num});
  $('newSlot').value='';
  await refresh();
  showPopup({title:'Slot Added',message:`Parking slot ${num} has been added.`,type:'success'});
},$('slotBtn'));

$('codeBtn').onclick=()=>scan($('code').value);

$('camBtn').onclick=run(async()=>{
  if(scanner)return;
  const s=new Html5Qrcode('reader');
  await s.start({facingMode:'environment'},{fps:10,qrbox:220},scan);
  scanner=s;
  say('Camera scanner active');
},$('camBtn'));

$('logout').onclick=logout;

document.addEventListener('click',e=>{
  const slotEl=e.target.closest('.slot.AVAILABLE');
  if(slotEl&&me?.role==='driver'){
    openBookModal(slotEl.dataset.slotId,slotEl.dataset.slotNum);
    return;
  }
  const {cancel,pay}=e.target.dataset;
  if(cancel){
    run(async()=>{
      await api('cancel/'+cancel,{});
      await refresh();
      showPopup({title:'Booking Cancelled',message:'The reservation was cancelled and the slot is now available.',type:'info'});
    },e.target)();
  }else if(pay){
    run(async()=>{
      await api('pay/'+pay,{});
      await refresh();
      showPopup({title:'Payment Recorded',message:'Payment has been marked as PAID.',type:'success'});
    },e.target)();
  }
});

[['lp','loginBtn'],['rp','regBtn'],['vehicle','bookBtn'],['modalVehicle','bookModalSubmit'],['code','codeBtn'],['newSlot','slotBtn']].forEach(([inputId,btnId])=>{
  $(inputId).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$(btnId).click()}});
});

function start(){
  $('login').hidden=true;$('app').hidden=$('logout').hidden=false;$('who').textContent=`${me.name} (${me.role})`;
  const driver=me.role==='driver';
  ['bookBox','myBox'].forEach(i=>$(i).hidden=!driver);
  ['scanBox','utilBox','histBox'].forEach(i=>$(i).hidden=driver);
  $('slotHint').hidden=!driver;
  $('adminBox').hidden=me.role!=='admin';
  const tick=async()=>{try{await refresh()}catch(e){say(e.message)}timer=setTimeout(tick,3000)};tick();
}

setInterval(()=>$('clock').textContent=new Date().toLocaleTimeString(),1000);
if(me)start();
