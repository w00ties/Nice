import {work} from './core.js';
self.onmessage=async ({data})=>{
 try{self.postMessage({value:await work(data)})}
 catch(e){self.postMessage({error:e.message||'Check inputs'})}
};
