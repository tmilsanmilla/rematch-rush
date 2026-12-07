import { PIXEL_ISSUER } from './pixel-oidc.mjs';

export function readPrivatePracticeOwner(env) {
 const accountId=env.REMATCH_PRIVATE_PRACTICE_ACCOUNT_ID;
 const subject=env.REMATCH_PRIVATE_PRACTICE_PIXEL_SUBJECT;
 if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(accountId||'') ||
     typeof subject!=='string' || !/^[\x21-\x7e]{1,256}$/.test(subject)) return null;
 return Object.freeze({accountId,subject,issuer:PIXEL_ISSUER});
}

export function ownsPrivatePractice(session, owner) {
 return !!session&&!!owner&&session.account_id===owner.accountId&&session.subject===owner.subject&&session.issuer===owner.issuer;
}
