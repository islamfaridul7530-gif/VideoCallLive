// Phase 2: write canonical private records, leave old source fields untouched.
// Never copy balances, confer roles, or approve legacy creator records.
const admin=require("firebase-admin");
const {prepareLegacyCopies}=require("./privacy-migration-plan.cjs");
const PROJECT="videocalllive-bcd7c";
if(process.env.GOOGLE_CLOUD_PROJECT!==PROJECT||process.env.PRIVACY_CANONICAL_STAGE!=="yes")throw Error("Explicit project and stage mode required");
admin.initializeApp({projectId:PROJECT,storageBucket:PROJECT+".firebasestorage.app"});
const db=admin.firestore();
const stats={users:0,deviceMigrated:0,creatorMigrated:0,manualCreatorReview:0,conflicts:0};
(async()=>{
 let cursor;
 while(true){
  let q=db.collection("users").orderBy(admin.firestore.FieldPath.documentId()).limit(100);
  if(cursor)q=q.startAfter(cursor);
  const page=await q.get();if(page.empty)break;
  for(const u of page.docs){
   stats.users++;
   const initialPath=u.get("creatorSelfiePath");
   let verifiedSelfie=false;
   if(typeof initialPath==="string"&&initialPath.startsWith("creatorApplications/"+u.id+"/")&&!initialPath.includes("..")&&!initialPath.includes("//")){
    const [exists]=await admin.storage().bucket().file(initialPath).exists();
    verifiedSelfie=exists;
   }
   const outcome=await db.runTransaction(async tx=>{
    const src=await tx.get(u.ref);if(!src.exists)return null;
    const d=src.data(), p=db.collection("privateUsers").doc(u.id), c=db.collection("creatorApplications").doc(u.id);
    const [pSnap,cSnap]=await Promise.all([tx.get(p),tx.get(c)]);
    if(d.creatorSelfiePath!==initialPath)return {conflicts:1};
    const plan=prepareLegacyCopies(d,pSnap.data()||{},cSnap.exists?cSnap.data():null,verifiedSelfie);
    // Do not write even a nonconflicting subset when another field on this user conflicts.
    if(plan.conflicts)return {conflicts:plan.conflicts};
    if(plan.device!==null)tx.set(p,{fcmTokens:plan.device},{merge:true});
    if(plan.creator!==null)tx.create(c,plan.creator);
    return plan;
   });
   if(!outcome)continue;
   stats.conflicts+=outcome.conflicts||0;
   if(outcome.conflicts)continue;
   if(outcome.device!==null)stats.deviceMigrated++;
   if(outcome.creator!==null)stats.creatorMigrated++;
   if(outcome.creator&&outcome.reviewRequired)stats.manualCreatorReview++;
  }
  cursor=page.docs[page.docs.length-1];if(page.size<100)break;
 }
 console.log(JSON.stringify({mode:"CANONICAL_PRIVATE_COPY_NO_SOURCE_DELETION",...stats}));
 if(stats.conflicts)process.exitCode=2;
})().catch(e=>{console.error("Canonical private staging failed:",e.code||e.name);process.exitCode=1;});
