export const OPEN_DISCIPLESHIP = {
  title: 'BUKLOD Open Discipleship Framework',
  motto: 'One Gospel. Diverse Curricula. Shared Mission.',
  statement: [
    'BUKLOD exists to serve the Body of Christ and strengthen local churches in fulfilling the Great Commission (Matthew 28:19–20). We affirm the authority of Scripture and the centrality of Jesus Christ and His Gospel.',
    'Our official curriculum is a resource for intentional biblical formation, not a claim to exclusive authority over discipleship. We respect the responsibility of local pastors and churches to select and teach biblically sound materials appropriate to their communities.',
    'Churches remain free to use their own curricula. Within BUKLOD, independent curriculum management is available only to official Organizations registered as Church whose church identity has been verified, without a separate curriculum approval; ordinary Clusters may not establish independent curricula. The presence of a resource on BUKLOD does not constitute an official BUKLOD endorsement; official recognition requires separate review for biblical soundness, integrity, accuracy and permission to use.',
    'We encourage cooperation rather than competition, accountability rather than control, and faithful discipleship rather than uniformity of methods. Participation records and rewards recognize documented activity, not a person’s spiritual worth. BUKLOD supports, but does not replace, the ministry and pastoral oversight of the local church.',
  ],
  localNotice: 'Organization-owned and shared materials remain under their respective authorized Organization or ministry. Sharing a resource does not make it an official BUKLOD lesson, grant BP, or confer curriculum equivalency.',
} as const;
export const RESOURCE_CATEGORIES = [
  { value: 'GENERAL', label: 'General resource' },
  { value: 'CHURCH_CURRICULUM', label: 'Organization curriculum' },
  { value: 'MINISTRY_RESOURCE', label: 'Shared ministry resource' },
] as const;
export type DiscipleshipResourceCategory = typeof RESOURCE_CATEGORIES[number]['value'];
export function discipleshipResourceLabel(value: string | null | undefined) {
  return RESOURCE_CATEGORIES.find(category => category.value === value)?.label ?? 'General resource';
}
