// Copy to the SERVER of each customer application. Never import in browser code.
export async function requireLicense(){
 const url=new URL('/api/license',process.env.ARGUS_CONTROL_URL);
 url.searchParams.set('client_id',process.env.ARGUS_CLIENT_ID);
 const response=await fetch(url,{headers:{Authorization:`Bearer ${process.env.ARGUS_LICENSE_KEY}`},cache:'no-store',signal:AbortSignal.timeout(5000)});
 if(!response.ok)throw new Error('LICENSE_UNAVAILABLE');
 const result=await response.json();
 if(result.active!==true)throw new Error('LICENSE_SUSPENDED');
 return result;
}
// Call before every protected server operation. Map suspended to HTTP 403,
// unavailable to HTTP 503. Also enforce access in the customer database:
// do not allow direct browser CRUD that bypasses this server check.
