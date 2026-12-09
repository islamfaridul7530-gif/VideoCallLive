// Stage legacy copies only. No source fields are removed; no privileges or balances are granted.
const admin=require("firebase-admin");
const {isDeepStrictEqual}=require("node:util");
const PROJECT="videocalllive-bcd7c";
if(process.env.GOOGLE_CLOUD_PROJECT!==PROJECT||process.env.PRIVACY_STAGE_COPY!=="yes")throw Error("Explicit project and copy mode required");
admin.initializeApp({projectId:PROJECT});
const db=admin.firestore();
const creator=["creatorName","creatorAge","creatorBio","creatorSelfiePath","creatorFaceDetected","creatorApplicationSubmittedAt","creatorApplicationStatus","creatorStatus","creatorApproved","creatorApplicationReviewedAt"];
const trigger=["creatorAge","creatorBio","creatorSelfiePath","creatorFaceDetected","creatorApplicationSubmittedAt"];
const has=(d,k)=>Object.prototype.hasOwnProperty.call(d,k);
const stats={users:0,creatorCopies:0,deviceCopies:0,unchanged:0,conflicts:0};
(async()=>{
 let cursor;
 while(true){
  let q=db.collection("users").orderBy(admin.firestore.FieldPath.documentId()).limit(100);
  if(cursor)q=q.startAfter(cursor);
  const page=await q.get();if(page.empty)break;
  for(const u of page.docs){
   stats.users++;
   const result=await db.runTransaction(async tx=>{
    const src=await tx.get(u.ref);
    if(!src.exists)return {};
    const d=src.data();
    const hasCreator=trigger.some(k=>has(d,k)),hasDevice=has(d,"fcmTokens");
    if(!hasCreator&&!hasDevice)return {};
    const dest=db.collection("privateUsers").doc(u.id);
    const p=(await tx.get(dest)).data()||{};
    const patch={};let conflict=false;
    if(hasCreator){
     const value=Object.fromEntries(creator.filter(k=>has(d,k)).map(k=>[k,d[k]]));
     if(!has(p,"v94LegacyCreatorCopy"))patch.v94LegacyCreatorCopy=value;
     else if(!isDeepStrictEqual(p.v94LegacyCreatorCopy,value))conflict=true;
    }
    if(hasDevice){
     const value=d.fcmTokens;
     if(!has(p,"v94LegacyDeviceCopy"))patch.v94LegacyDeviceCopy=value;
     else if(!isDeepStrictEqual(p.v94LegacyDeviceCopy,value))conflict=true;
    }
    if(Object.keys(patch).length)tx.set(dest,patch,{merge:true});
    return {creator:has(patch,"v94LegacyCreatorCopy"),device:has(patch,"v94LegacyDeviceCopy"),conflict,unchanged:!Object.keys(patch).length};
   });
   if(result.creator)stats.creatorCopies++;
   if(result.device)stats.deviceCopies++;
   if(result.conflict)stats.conflicts++;
   if(result.unchanged)stats.unchanged++;
  }
  cursor=page.docs[page.docs.length-1];if(page.size<100)break;
 }
 console.log(JSON.stringify({mode:"COPY_ONLY_NO_SOURCE_DELETION",...stats}));
 if(stats.conflicts)process.exitCode=2;
})().catch(e=>{console.error("Stage copy failed:",e.code||e.name);process.exitCode=1;});
