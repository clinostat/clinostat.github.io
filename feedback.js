(()=>{
'use strict';
const Q=[["How useful was this forecast comparison?",["Very useful","Somewhat useful","Not useful","Unsure"]],["How clearly did the page explain accuracy and errors?",["Very clearly","Mostly clearly","Unclear","Unsure"]],["How relevant is this task to your organization?",["Very relevant","Somewhat relevant","Not relevant","Unsure"]],["What would improve the results page most?",["Simpler language","Clearer error comparison","Better explanation of ranges","More examples","No change"]],["Would this tool address a problem your organization experiences?",["Yes","Partly","No","Unsure"]],["Which forecasting module would be most valuable?",["Visits and appointment demand","Staff hours","Routine supplies","None","Unsure"]],["How easy was the software to navigate?",["Very easy","Somewhat easy","Somewhat difficult","Very difficult","Unable to finish"]],["Did you understand the uncertainty and limitations?",["Yes","Partly","No","Unsure"]],["Would you be interested in a future supervised usability evaluation?",["Yes","Maybe","No","Not my decision"]],["Would your organization be open to discussing a potential research partnership?",["Open to a conversation","Maybe","No","Not authorized to answer"]],["Which forecast horizon would be most useful to evaluate?",["1 week","2 weeks","4 weeks","None","Unsure"]],["What would most improve the pilot?",["Faster results","Better mobile layout","More realistic fictional examples","Clearer instructions","More accessible controls","No change"]],["How should these results be used?",["For fictional learning only","For real planning","Unsure"]],["May the organizer contact you once about this pilot?",["Yes, one follow-up","No"]]];
const $=id=>document.getElementById(id);
const picks=Q.map(([question,choices],i)=>{
 const label=document.createElement('label'),select=document.createElement('select');
 select.autocomplete='off';select.id='q'+i;label.htmlFor=select.id;label.textContent=question;
 select.append(new Option('Skip',''));
 for(const choice of choices)select.append(new Option(choice,choice));
 label.append(select);$([8,9,13].includes(i)?'contact':[0,3].includes(i)?'ratings':'extra').append(label);return select
});
const focus=id=>$(id).focus();
function count(){$('count').textContent=$('note').value.length+' / 400'}
$('note').oninput=count;
function validate(text){
 return text.length<=400&&!/(?:@|https?:|www\.|\b(?:MRN|DOB|SSN)\b|(?:\d[\s.()+/-]*){4,}|[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069])/i.test(text);
}
function edit(){
 $('preview').hidden=true;$('edit').hidden=false;$('summary').textContent='';$('error').textContent='';$('consent').checked=false;$('send').disabled=true;$('status').textContent='';
}
function clear(){
 edit();$('note').value='';count();picks.forEach(s=>s.selectedIndex=0);document.querySelectorAll('details').forEach(d=>d.open=false);$('reply').value='';$('addressBox').hidden=true;
}
function makeBody(){
 const note=$('note').value.trim(),lines=picks.flatMap((s,i)=>s.value?[Q[i][0]+' '+s.value]:[]);
 if(!note&&!picks.slice(0,13).some(s=>s.value))throw Error('Add one product comment or rating first.');
 if(!validate(note))throw Error('Please remove contact details, links, identifiers or long numbers from your comment.');
 if(picks[13].selectedIndex===1){if(!$('reply').value||!$('reply').validity.valid||!/^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}$/.test($('reply').value))throw Error('Enter a valid work email or remove follow-up permission.');lines.push('Follow-up email: '+$('reply').value)}
 return ['Clinostat pilot feedback',...(note?['Comment: '+note]:[]),...lines].join('\n');
}
$('review').onclick=()=>{
 try{$('summary').textContent=makeBody()}catch(e){$('error').textContent=e.message;focus('note');return}
 $('edit').hidden=true;$('preview').hidden=false;focus('reviewTitle')
};
$('consent').onchange=()=>{$('send').disabled=!$('consent').checked};
$('back').onclick=()=>{edit();focus('note')};
for(const id of ['discard','reset'])$(id).onclick=()=>{clear();focus('note')};
$('send').onclick=async()=>{
 if(!$('consent').checked)return;
 try{
 const body=makeBody();
 if(body!==$('summary').textContent)throw Error('The answers changed. Edit and review them again.');
 const endpoint='https://script.google.com/macros/s/AKfycbx8AW2xCZiyztAL8WWuuxfnZFW6CtD_4Dukw-N0tn4BqE78yYzFPXvAQt_B-j39UaDA-g/exec';
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint))throw Error('Delivery is not connected in this preview. Nothing was sent.');
 const payload={consent:true,website:$('website').value,note:$('note').value.trim(),answers:picks.map(s=>s.value),email:picks[13].selectedIndex===1?$('reply').value.trim():''};
 const post=document.createElement('form');post.method='POST';post.action=endpoint;
 const field=document.createElement('input');field.type='hidden';field.name='payload';field.value=JSON.stringify(payload);
 post.append(field);document.body.append(post);$('send').disabled=true;
 $('status').textContent='Opening Google’s confirmation page. If it does not open, delivery is unconfirmed.';
 post.submit();post.remove();setTimeout(()=>{$('send').disabled=!$('consent').checked},15000);
 }catch(e){$('status').textContent=e.message}
};
picks[13].onchange=()=>{$('addressBox').hidden=picks[13].selectedIndex!==1;if($('addressBox').hidden)$('reply').value=''};
window.addEventListener('pagehide',clear);window.addEventListener('pageshow',clear);
})();
