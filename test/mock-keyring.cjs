const {existsSync,mkdirSync,readFileSync,writeFileSync}=require("node:fs");
const {homedir}=require("node:os");
const {resolve}=require("node:path");
const root=resolve(homedir(),".memo-test-keyring");
class Entry{
  constructor(service,account){this.key=service+":"+account;}
  getSecret(){
    if(process.env.MEMO_TEST_KEYRING_FAIL==="1")throw Error("KEYRING_UNAVAILABLE");
    const path=resolve(root,encodeURIComponent(this.key));
    return existsSync(path)?Buffer.from(readFileSync(path,"utf8"),"base64"):null;
  }
  setSecret(secret){
    if(process.env.MEMO_TEST_KEYRING_FAIL==="1")throw Error("KEYRING_UNAVAILABLE");
    mkdirSync(root,{recursive:true,mode:0o700});
    writeFileSync(resolve(root,encodeURIComponent(this.key)),Buffer.from(secret).toString("base64"),{mode:0o600});
  }
}
exports.Entry=Entry;
