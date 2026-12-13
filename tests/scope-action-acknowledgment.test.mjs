import test from 'node:test';
import assert from 'node:assert/strict';
import {acknowledgmentLabel,actionStatusLabel} from '../src/lib/actionAcknowledgment.ts';

test('history shows only explicit recipient acknowledgment of the recorded assignment version',()=>{
  const event={actor_id:'recipient',version:3,created_at:'2026-12-09T00:00:00Z'};
  const history=['assigned','sent','opened','absent','submit','verify','completed'].map(action=>({...event,action}));
  history.push({...event,action:'acknowledge',actor_id:'sender'});
  assert.equal(acknowledgmentLabel('recipient',history,false),'No explicit acknowledgment recorded.');
  history.push({...event,action:'acknowledge'});
  assert.match(acknowledgmentLabel('recipient',history,false),/^Recipient acknowledged assignment version 2 · /);
  assert.equal(acknowledgmentLabel('recipient',null,true),'Acknowledgment unavailable.');
  assert.equal(acknowledgmentLabel('recipient',null,false),'Checking acknowledgment…');
});

test('summary status alone cannot claim acknowledgment',()=>{
  assert.equal(actionStatusLabel('acknowledged'),'open');
  assert.equal(actionStatusLabel('completed'),'completed');
});
