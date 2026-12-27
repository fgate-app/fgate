// Scope IDs and lifetime limits are shared by the API and its management form.
export const API_TOKEN_MAX_DAYS=365;
export const API_TOKEN_DEFAULT_DAYS=30;
export const API_TOKEN_SCOPES=[
 {value:'read',permission:'read',label:'API read access'},
 {value:'gateways:write',permission:'profiles:write',label:'API gateway management'},
 {value:'rules:write',permission:'settings:write',label:'API rule management'},
 {value:'clients:write',permission:'settings:write',label:'API client address management'},
 {value:'dns:write',permission:'settings:write',label:'API DNS resolver management'},
];
