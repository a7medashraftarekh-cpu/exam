import {initializeApp} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {getAuth,signInAnonymously,signInWithEmailAndPassword,signOut} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {getFirestore,doc,collection,getDoc,getDocs,updateDoc,onSnapshot,writeBatch,runTransaction,serverTimestamp} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import config from "./config.js";
const fb=initializeApp(config),auth=getAuth(fb),db=getFirestore(fb),ADMIN="admin@exam.local",KEY="attempt";
const app=document.getElementById("app"),$=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
let Q,timer,stop;
const LAST="lastResult";
const save=a=>localStorage.setItem(KEY,JSON.stringify(a)),load=()=>{try{return JSON.parse(localStorage.getItem(KEY))}catch{return null}};
const score=(a,k)=>k.tf.filter((v,i)=>a.tf[i]===v).length+k.mcq.filter((v,i)=>a.mcq[i]===v).length;

function home(msg=""){
  app.innerHTML=`<label>اسم الطالب رباعي<input type="text" id="name"></label><label>كود الدخول<input type="password" id="code" inputmode="numeric" maxlength="6"></label><button id="go">ابدأ الامتحان</button><div class="err">${msg}</div>`;
  $("go").onclick=start;
  let l;try{l=JSON.parse(localStorage.getItem(LAST))}catch{}
  if(l&&auth.currentUser?.uid===l.uid){app.insertAdjacentHTML("beforeend",'<button id="my">عرض نتيجتي</button>');$("my").onclick=()=>result(l.id)}
}
async function start(){
  const name=$("name").value.trim(),code=$("code").value.trim(),btn=$("go");
  if(!/^\d{6}$/.test(code))return home("اكتب كودًا من 6 أرقام.");
  btn.disabled=true;
  try{
    await signInAnonymously(auth);
    const cref=doc(db,"codes",code);
    if(!(await getDoc(cref)).exists()){
      try{await signInWithEmailAndPassword(auth,ADMIN,code)}catch{return home("الكود غير صحيح.")}
      return admin();
    }
    if(name.length<3)return home("اكتب اسمك أولًا.");
    const aref=doc(collection(db,"attempts")),uid=auth.currentUser.uid;
    await runTransaction(db,async t=>{
      const c=(await t.get(cref)).data();
      if(c.max&&c.uses>=c.max)throw Error("used");
      t.update(cref,{uses:c.uses+1});
      t.set(aref,{code,name,uid,submitted:false,at:serverTimestamp()});
    });
    const a={id:aref.id,uid,end:Date.now()+90*60000,tf:[],mcq:[],essays:["","",""]};
    save(a);exam(a);
  }catch(e){home(e.message==="used"?"هذا الكود استُخدم مرتين بالفعل.":"تعذر الاتصال. راجع الإنترنت وإعدادات Firebase.")}
}
function exam(a){
  const radios=(n,i,opts,val)=>opts.map(([v,t])=>`<label><input type="radio" name="${n}${i}" data-g="${n}" data-i="${i}" value="${v}" ${val===v?"checked":""}> ${t}</label>`).join("");
  app.innerHTML=`<div id="timer"></div>
  <h2>السؤال الأول: ضع (صح) أو (خطأ) — ٢٠ درجة</h2>${Q.tf.map((q,i)=>`<fieldset><legend>${i+1}. ${q}</legend>${radios("tf",i,[[true,"صح"],[false,"خطأ"]],a.tf[i])}</fieldset>`).join("")}
  <h2>السؤال الثاني: اختر الإجابة الصحيحة — ١٥ درجة</h2>${Q.mcq.map((q,i)=>`<fieldset><legend>${i+1}. ${q[0]}</legend>${radios("mcq",i,q.slice(1).map((t,j)=>[j,t]),a.mcq[i])}</fieldset>`).join("")}
  <h2>السؤال الثالث: المقالي (أجب عن الجميع) — ٢٥ درجة</h2>${Q.essay.map((q,i)=>`<label>${i+1}. ${q}<textarea data-e="${i}">${esc(a.essays[i])}</textarea></label>`).join("")}
  <button id="send">تسليم ورقة الإجابة</button><div class="err" id="msg"></div>`;
  app.oninput=e=>{const d=e.target.dataset;
    if(d.g)a[d.g][d.i]=d.g==="tf"?e.target.value==="true":+e.target.value;
    if(d.e)a.essays[d.e]=e.target.value;
    save(a)};
  let armed=false;
  $("send").onclick=()=>{if(armed)return submit(a);armed=true;$("send").textContent="اضغط مرة أخرى لتأكيد التسليم"};
  clearInterval(timer);
  const tick=()=>{const s=Math.max(0,Math.floor((a.end-Date.now())/1000));$("timer").textContent=`الوقت المتبقي ${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`;if(!s){clearInterval(timer);submit(a)}};
  timer=setInterval(tick,1000);tick();
}
async function submit(a){
  clearInterval(timer);$("send").disabled=true;
  try{
    const b=writeBatch(db),fill=(x,n)=>Array.from({length:n},(_,i)=>x[i]??null);
    b.update(doc(db,"attempts",a.id),{answers:{tf:fill(a.tf,20),mcq:fill(a.mcq,15)},essays:a.essays,submitted:true});
    b.set(doc(db,"done",a.uid),{a:a.id});
    await b.commit();
    localStorage.removeItem(KEY);app.oninput=null;
    localStorage.setItem(LAST,JSON.stringify({id:a.id,uid:a.uid}));
    result(a.id);
  }catch{$("send").disabled=false;$("msg").textContent="لم يتم التسليم. إجاباتك محفوظة، تأكد من الإنترنت واضغط تسليم مرة أخرى."}
}
async function result(id){
  scrollTo(0,0);app.innerHTML="<h2>جارٍ حساب النتيجة…</h2>";
  try{
    const k=(await getDoc(doc(db,"private","key"))).data();
    stop?.();
    stop=onSnapshot(doc(db,"attempts",id),d=>{
      const x=d.data(),t=score({tf:x.answers.tf,mcq:[]},k),m=score({tf:[],mcq:x.answers.mcq},k),e=x.essayScore;
      app.innerHTML=`<h2>نتيجة الامتحان</h2><p>الطالب: ${esc(x.name)}</p><table>
      <tr><th>السؤال</th><th>الدرجة</th></tr><tr><td>صح وخطأ</td><td>${t} من 20</td></tr><tr><td>اختياري</td><td>${m} من 15</td></tr>
      <tr><td>مقالي</td><td>${e==null?"قيد التصحيح":e+" من 25"}</td></tr>
      <tr><th>${e==null?"المجموع حتى الآن":"المجموع النهائي"}</th><th>${e==null?(t+m)+" من 35":(t+m+e)+" من 60"}</th></tr></table>
      <button id="back">الصفحة الرئيسية</button>`;
      $("back").onclick=()=>{stop();home()};
    });
  }catch{app.innerHTML=`<p>تم التسليم، وتعذر عرض النتيجة. راجع الإنترنت ثم أعد فتح الصفحة.</p>`}
}
async function admin(){
  const [cs,as,ks]=await Promise.all([getDocs(collection(db,"codes")),getDocs(collection(db,"attempts")),getDoc(doc(db,"private","key"))]);
  const k=ks.data(),list=as.docs.map(d=>({id:d.id,...d.data()}));
  app.innerHTML=`<h2>لوحة الأدمن</h2><label>ملف التهيئة setup-data.json (أول مرة فقط، وإعادة رفعه تصفّر العدادات)<input type="file" id="file" accept=".json"></label><div id="msg"></div>
  <button id="ref">تحديث</button> <button id="out">خروج</button>
  ${cs.docs.map(c=>{const d=c.data(),m=list.filter(x=>x.code===c.id);return `<h2>${c.id} — دخل ${d.uses} ${d.max?"من "+d.max:"(غير محدود)"}، سلّم ${m.filter(x=>x.submitted).length}</h2>${m.map(x=>{
    if(!x.submitted||!k)return `<p>${esc(x.name)}: لم يسلّم</p>`;
    const o=score(x.answers,k),e=x.essayScore;
    return `<details><summary>${esc(x.name)}: موضوعي ${o}/35، مقالي ${e??"لم يصحح"}، المجموع ${e==null?"—":o+e}/60</summary>${x.essays.map((t,i)=>`<b>${esc(Q.essay[i])}</b><p>${esc(t)||"بدون إجابة"}</p><p><i>نموذج الإجابة: ${esc(k.model[i])}</i></p>`).join("")}<input type="number" min="0" max="25" value="${e??""}" id="s${x.id}"> <button data-id="${x.id}">حفظ درجة المقالي</button></details>`}).join("")}`}).join("")}`;
  $("ref").onclick=admin;
  $("out").onclick=async()=>{await signOut(auth);home()};
  app.querySelectorAll("[data-id]").forEach(b=>b.onclick=async()=>{const v=$("s"+b.dataset.id).value;if(v===""||v<0||v>25)return;await updateDoc(doc(db,"attempts",b.dataset.id),{essayScore:+v});admin()});
  $("file").onchange=async e=>{try{const s=JSON.parse(await e.target.files[0].text()),b=writeBatch(db);
    s.codes.forEach(c=>b.set(doc(db,"codes",c.code),{uses:0,max:c.max}));b.set(doc(db,"private","key"),s.key);await b.commit();admin()}catch{$("msg").textContent="فشل الرفع. راجع القواعد والملف."}};
}
(async()=>{
  Q=await (await fetch("questions.json")).json();
  await auth.authStateReady();
  const a=load();
  if(a&&auth.currentUser?.uid===a.uid)exam(a);else home();
})();
