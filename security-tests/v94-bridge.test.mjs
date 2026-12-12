import {readFileSync} from "node:fs";
import {initializeTestEnvironment,assertFails,assertSucceeds} from "@firebase/rules-unit-testing";
import {doc,getDoc,setDoc,getDocs,collection} from "firebase/firestore";
const env=await initializeTestEnvironment({projectId:"demo-forivox-security",firestore:{rules:readFileSync("firestore.bridge.rules","utf8")}});
try{
 await env.withSecurityRulesDisabled(async c=>{
  await setDoc(doc(c.firestore(),"users","alice"),{displayName:"Alice"});
  await setDoc(doc(c.firestore(),"creatorApplications","alice"),{creatorApplicationStatus:"legacy_review_required"});
  await setDoc(doc(c.firestore(),"privateUsers","alice"),{test:true});
 });
 const a=env.authenticatedContext("alice").firestore(),b=env.authenticatedContext("bob").firestore();
 const owner=env.authenticatedContext("cmnDofW7OcYP2FvTV2KA1uTARM22",{admin:true}).firestore();
 const unclaimed=env.authenticatedContext("cmnDofW7OcYP2FvTV2KA1uTARM22").firestore();
 await assertSucceeds(getDoc(doc(b,"users","alice")));
 await assertSucceeds(setDoc(doc(a,"users","alice"),{displayName:"Alice updated"},{merge:true}));
 for(const path of ["creatorApplications","privateUsers"]){
  await assertSucceeds(getDoc(doc(a,path,"alice")));
  await assertFails(getDoc(doc(b,path,"alice")));
  await assertFails(setDoc(doc(a,path,"alice"),{forged:true}));
  await assertFails(getDocs(collection(a,path)));
 }
 await assertSucceeds(getDocs(collection(owner,"creatorApplications")));
 await assertFails(getDocs(collection(unclaimed,"creatorApplications")));
 await assertFails(getDoc(doc(owner,"privateUsers","alice")));
 console.log("Compatibility bridge assertions passed");
}finally{await env.cleanup();}
