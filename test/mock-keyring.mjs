import {registerHooks} from "node:module";

const url=new URL("./mock-keyring.cjs",import.meta.url).href;
registerHooks({resolve(specifier,context,nextResolve){
  if(specifier==="@napi-rs/keyring")return {url,shortCircuit:true};
  return nextResolve(specifier,context);
}});
