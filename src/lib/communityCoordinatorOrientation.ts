export const COORDINATOR_ORIENTATION=[
 {lesson:'Mission: promotion, marketing, welcoming members and partnership building. Participation must be voluntary.',question:'What is a coordinator’s main purpose?',choices:['Monitor private member activity','Promote BUKLOD and welcome communities','Require everyone to join']},
 {lesson:'Respect privacy and consent. Do not collect private contact lists or send unsolicited bulk messages.',question:'How should you invite people?',choices:['Ask permission and share accurate information','Scrape phone numbers','Send bulk unsolicited messages']},
 {lesson:'Cash incentives apply only under approved rules. Territorial payments are recorded by Admin, not automatic transfers. Never promise earnings.',question:'What may you promise?',choices:['Guaranteed income','Instant automated cash','Only accurate approved policy, without guaranteed earnings']},
 {lesson:'Coordinators have the right to dignity, rest, confidential support and voluntary resignation without retaliation.',question:'What should happen when a coordinator needs help?',choices:['Punish inactivity','Offer confidential support or rest','Publish private concerns']}
] as const;
export function normalizeCoordinatorCredential(value:string):string|null {
 const cleaned=value.trim().replace(/^BUKLOD-CCS:/i,'').toLowerCase();
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(cleaned)?cleaned:null;
}
