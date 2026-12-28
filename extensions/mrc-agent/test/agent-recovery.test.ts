import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPlanAgentId,
  shouldOfferPlanContinue,
  shouldShowRetryAction,
} from '../webview/src/components/agent/helpers';

const idleBase = {
  activeSessionId: 's1',
  streaming: false,
  sending: false,
  sessionBusy: false,
  recoveryReason: null,
  hasRetryError: false,
  lastConversationRole: 'assistant' as const,
};

test('shows retry when the session stopped or errored', () => {
  assert.equal(shouldShowRetryAction(idleBase), false);
  assert.equal(
    shouldShowRetryAction({ ...idleBase, recoveryReason: 'aborted' }),
    true
  );
  assert.equal(
    shouldShowRetryAction({ ...idleBase, recoveryReason: 'failed' }),
    true
  );
  assert.equal(
    shouldShowRetryAction({ ...idleBase, recoveryReason: 'interrupted' }),
    true
  );
  assert.equal(
    shouldShowRetryAction({ ...idleBase, recoveryReason: 'error' }),
    true
  );
});

test('shows retry for retry errors and unanswered user prompts', () => {
  assert.equal(shouldShowRetryAction({ ...idleBase, hasRetryError: true }), true);
  assert.equal(
    shouldShowRetryAction({ ...idleBase, lastConversationRole: 'user' }),
    true
  );
});

test('hides retry while the session is active or missing', () => {
  assert.equal(
    shouldShowRetryAction({ ...idleBase, activeSessionId: null, recoveryReason: 'aborted' }),
    false
  );
  assert.equal(
    shouldShowRetryAction({ ...idleBase, recoveryReason: 'aborted', streaming: true }),
    false
  );
  assert.equal(
    shouldShowRetryAction({ ...idleBase, recoveryReason: 'aborted', sending: true }),
    false
  );
  assert.equal(
    shouldShowRetryAction({ ...idleBase, recoveryReason: 'aborted', sessionBusy: true }),
    false
  );
});

test('offers build continuation only for idle plan responses', () => {
  assert.equal(isPlanAgentId('plan'), true);
  assert.equal(isPlanAgentId('Plan'), true);
  assert.equal(isPlanAgentId('build'), false);
  assert.equal(isPlanAgentId(undefined), false);

  const planBase = {
    hasActiveSession: true,
    agentId: 'plan',
    streaming: false,
    sending: false,
    sessionBusy: false,
    hasAssistantText: true,
  };
  assert.equal(shouldOfferPlanContinue(planBase), true);
  assert.equal(shouldOfferPlanContinue({ ...planBase, agentId: 'build' }), false);
  assert.equal(shouldOfferPlanContinue({ ...planBase, hasAssistantText: false }), false);
  assert.equal(shouldOfferPlanContinue({ ...planBase, hasActiveSession: false }), false);
  assert.equal(shouldOfferPlanContinue({ ...planBase, streaming: true }), false);
  assert.equal(shouldOfferPlanContinue({ ...planBase, sending: true }), false);
  assert.equal(shouldOfferPlanContinue({ ...planBase, sessionBusy: true }), false);
});
