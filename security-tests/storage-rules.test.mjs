import {readFileSync} from "node:fs";
import {initializeTestEnvironment,assertFails,assertSucceeds} from "@firebase/rules-unit-testing";
import {ref,uploadBytes,getBytes} from "firebase/storage";
const env=await initializeTestEnvironment({projectId:"demo-forivox-security",storage:{rules:readFileSync("storage.rules","utf8")}});
try {
 const a=env.authenticatedContext("alice").storage(), b=env.authenticatedContext("bob").storage();
 const admin=env.authenticatedContext("cmnDofW7OcYP2FvTV2KA1uTARM22",{admin:true}).storage(), anon=env.unauthenticatedContext().storage();
 const bytes=new Uint8Array([255,216,255,217]), meta={contentType:"image/jpeg"};
 await assertSucceeds(uploadBytes(ref(a,"profilePhotos/alice/main.jpg"),bytes,meta));
 await assertFails(uploadBytes(ref(b,"profilePhotos/alice/main.jpg"),bytes,meta));
 await assertFails(uploadBytes(ref(a,"profilePhotos/alice/other.bin"),bytes,{contentType:"application/octet-stream"}));
 await assertFails(getBytes(ref(anon,"profilePhotos/alice/main.jpg")));
 await assertSucceeds(getBytes(ref(b,"profilePhotos/alice/main.jpg")));
 await assertSucceeds(uploadBytes(ref(a,"creatorApplications/alice/selfie.jpg"),bytes,meta));
 await assertFails(uploadBytes(ref(b,"creatorApplications/alice/selfie.jpg"),bytes,meta));
 await assertFails(getBytes(ref(b,"creatorApplications/alice/selfie.jpg")));
 await assertFails(getBytes(ref(anon,"creatorApplications/alice/selfie.jpg")));
 await assertFails(getBytes(ref(env.authenticatedContext("other-admin",{admin:true}).storage(),"creatorApplications/alice/selfie.jpg")));
 await assertSucceeds(getBytes(ref(admin,"creatorApplications/alice/selfie.jpg")));
 console.log("Storage rule assertions passed");
} finally {await env.cleanup();}
