// Dry run only. Do not print raw user data, IDs, or storage paths.
// Run using existing service account, against the explicitly named project.
const admin=require("firebase-admin");
const {isDeepStrictEqual}=require("node:util");
const PROJECT="videocalllive-bcd7c";
if(process.env.GOOGLE_CLOUD_PROJECT!==PROJECT)throw Error("Wrong project");
admin.initializeApp({projectId:PROJECT});
const db=admin.firestore();
const creator=["creatorName","creatorAge","creatorBio","creatorSelfiePath","creatorFaceDetected","creatorApplicationSubmittedAt","creatorApplicationStatus","creatorStatus","creatorApproved","creatorApplicationReviewedAt"];
const triggers=["creatorAge","creatorBio","creatorSelfiePath","creatorFaceDetected","creatorApplicationSubmittedAt"];
const contact=["phone","phoneNumber","email","mobile","mobileNumber","bankAccount","bankAccountNumber","accountNumber","ifsc","ifscCode","bankDetails","accountHolderName","upiId"];
const wallet=["coins","coinBalance","earnings","creatorEarnings","walletBalance","withdrawableBalance"];
const has=(d,k)=>Object.prototype.hasOwnProperty.call(d,k);
const stats={users:0,creatorCandidates:0,creatorConflicts:0,creatorWithoutSelfie:0,creatorMissingStorageObject:0,creatorUnexpectedPath:0,deviceCandidates:0,contactCandidates:0,walletReview:0,privateDestinationConflicts:0};
(async()=>{
 let cursor;
 while(true){
  let q=db.collection("users").orderBy(admin.firestore.FieldPath.documentId()).limit(100);
  if(cursor)q=q.startAfter(cursor);
  const page=await q.get();if(page.empty)break;
  for(const u of page.docs){
   stats.users++;
   const d=u.data();
   if(wallet.some(k=>has(d,k)))stats.walletReview++;
   const fields=contact.filter(k=>has(d,k));
   if(fields.length)stats.contactCandidates++;
   if(has(d,"fcmTokens"))stats.deviceCandidates++;
   if(fields.length||has(d,"fcmTokens")){
    const p=(await db.collection("privateUsers").doc(u.id).get()).data()||{};
    if(fields.some(k=>has(p,k)&&!isDeepStrictEqual(d[k],p[k])))stats.privateDestinationConflicts++;
   }
   if(!triggers.some(k=>has(d,k)))continue;
   stats.creatorCandidates++;
   const p=(await db.collection("creatorApplications").doc(u.id).get()).data()||{};
   if(creator.some(k=>has(d,k)&&has(p,k)&&!isDeepStrictEqual(d[k],p[k])))stats.creatorConflicts++;
   if(!d.creatorSelfiePath){stats.creatorWithoutSelfie++;continue;}
   if(typeof d.creatorSelfiePath!=="string"||!d.creatorSelfiePath.startsWith("creatorApplications/"+u.id+"/")||d.creatorSelfiePath.includes("..")){
    stats.creatorUnexpectedPath++;continue;
   }
   const bucket=admin.storage().bucket(PROJECT+".appspot.com");
   // The actual bucket may differ. Report probe as unresolved rather than guessing another bucket.
   try{const [exists]=await bucket.file(d.creatorSelfiePath).exists();if(!exists)stats.creatorMissingStorageObject++;}
   catch{stats.creatorMissingStorageObject++;}
  }
  cursor=page.docs[page.docs.length-1];if(page.size<100)break;
 }
 console.log(JSON.stringify({mode:"DRY_RUN_NO_WRITES",...stats}));
})().catch(e=>{console.error("Migration preview failed:",e.code||e.name);process.exitCode=1;});
