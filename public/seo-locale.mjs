// A locale in an explicit search landing URL takes precedence over device/saved
// settings. Ordinary board URLs remain locale-adaptive, as before.
const languages=new Set(['es','en','fr','ru','uk','zh']);
export const seoLocale=lang=>languages.has(lang)?lang:null;
export const boardPath=(network,lang)=>`/${seoLocale(lang)?lang+'/':''}${network}/`;
