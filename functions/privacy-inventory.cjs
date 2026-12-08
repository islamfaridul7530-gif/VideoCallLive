// Read-only inventory. No personal values or document IDs are printed.
const admin = require("firebase-admin");
const PROJECT = "videocalllive-bcd7c";
if (process.env.GOOGLE_CLOUD_PROJECT !== PROJECT)
  throw new Error("Set GOOGLE_CLOUD_PROJECT to the intended project explicitly");
admin.initializeApp({projectId:PROJECT});
const db=admin.firestore();
const groups={
  creator:["creatorAge","creatorBio","creatorSelfiePath","creatorFaceDetected","creatorApplicationSubmittedAt"],
  contact:["phone","phoneNumber","email","mobile","mobileNumber","bankAccount","bankAccountNumber","accountNumber","ifsc","ifscCode","bankDetails","accountHolderName","upiId"],
  device:["fcmTokens"],
  wallet:["coins","coinBalance","earnings","creatorEarnings","walletBalance","withdrawableBalance"]
};
(async()=>{
  let cursor=null, users=0, counts={}, grouped={};
  do {
    let query=db.collection("users").orderBy(admin.firestore.FieldPath.documentId()).limit(200);
    if(cursor)query=query.startAfter(cursor);
    const page=await query.get();
    if(page.empty)break;
    for(const doc of page.docs){
      users++;
      const d=doc.data();
      for(const [group,fields] of Object.entries(groups)){
        let found=false;
        for(const field of fields)if(Object.prototype.hasOwnProperty.call(d,field)){
          counts[field]=(counts[field]||0)+1;found=true;
        }
        if(found)grouped[group]=(grouped[group]||0)+1;
      }
    }
    cursor=page.docs[page.docs.length-1];
    if(page.size<200)break;
  } while(true);
  console.log(JSON.stringify({mode:"READ_ONLY",users,grouped,fieldCounts:counts},null,2));
})().catch(e=>{console.error("Privacy inventory failed:",e.code||e.name);process.exitCode=1;});
