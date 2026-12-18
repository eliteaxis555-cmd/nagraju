/**
 * Transfer decision table (Phase 2, AGENT-15).
 *
 * Implements plan section 4 "When to transfer" and section 9 transfer rules:
 *   - eligible reasons: caller asks for a person/owner/manager, complaint or
 *     dispute, payment/billing/delivery/exchange/warranty, large or contractor
 *     order that needs negotiation (client-confirmed), or the agent could not
 *     answer after two tries;
 *   - never-transfer reasons: branch-specific staff, address, listed price,
 *     estimate details, visit planning, branch info, and other/unknown
 *     questions;
 *   - a transfer happens only when the reason is eligible AND every gate is
 *     open: transfers_enabled, a non-empty destination_number,
 *     transfer_hours_known, within_transfer_hours and someone_available. The
 *     large-contractor-order reason additionally requires
 *     large_order_rule_confirmed (default false);
 *   - otherwise the agent takes a message and creates the mapped ticket
 *     type; flags default off/false because the client has not supplied a
 *     destination, hours or the large-order rule.
 *
 * Pure erasable TypeScript: no enums/namespaces, no Node imports, no env
 * reads, no I/O.
 */

export type TransferReason =
  | 'asks_person'
  | 'complaint'
  | 'billing_delivery_warranty'
  | 'large_contractor_order'
  | 'unable_after_two_tries'
  | 'branch_specific_staff'
  | 'address'
  | 'price'
  | 'estimate_details'
  | 'visit_planning'
  | 'branch_info'
  | 'other';

export type OtherwiseTicketType = 'product_followup' | 'complaint' | 'estimate_request' | 'callback';

export type TransferAction = 'transfer' | 'message_and_ticket' | 'complete_without_transfer';

export interface TransferDecisionInput {
  reason: TransferReason;
  transfers_enabled?: boolean;
  destination_number?: string | null;
  transfer_hours_known?: boolean;
  within_transfer_hours?: boolean;
  someone_available?: boolean;
  large_order_rule_confirmed?: boolean;
}

export interface TransferDecision {
  action: TransferAction;
  otherwise_ticket_type: OtherwiseTicketType | null;
  reason: string;
}

const OTHERWISE_TICKET_BY_REASON: Record<string, OtherwiseTicketType> = {
  asks_person: 'callback',
  complaint: 'complaint',
  billing_delivery_warranty: 'product_followup',
  unable_after_two_tries: 'product_followup',
  large_contractor_order: 'estimate_request',
};

/**
 * Reasons that never transfer (AGENT-15):
 *   branch_specific_staff, address, price, estimate_details, visit_planning,
 *   branch_info and other/unknown. They fall through the missing-map check and
 *   return complete_without_transfer.
 */
export function decideTransfer(input: TransferDecisionInput): TransferDecision {
  const safe: TransferDecisionInput = input ?? ({} as TransferDecisionInput);
  const reason = typeof safe.reason === 'string' ? safe.reason.trim().toLowerCase() : '';
  const otherwiseType = Object.prototype.hasOwnProperty.call(OTHERWISE_TICKET_BY_REASON, reason)
    ? OTHERWISE_TICKET_BY_REASON[reason]
    : null;

  if (otherwiseType === null) {
    return {
      action: 'complete_without_transfer',
      otherwise_ticket_type: null,
      reason: 'never_transfer_question',
    };
  }

  if (reason === 'large_contractor_order' && safe.large_order_rule_confirmed !== true) {
    return {
      action: 'message_and_ticket',
      otherwise_ticket_type: otherwiseType,
      reason: 'large_order_rule_not_confirmed',
    };
  }

  if (safe.transfers_enabled !== true) {
    return {
      action: 'message_and_ticket',
      otherwise_ticket_type: otherwiseType,
      reason: 'transfers_disabled',
    };
  }

  if (typeof safe.destination_number !== 'string' || safe.destination_number.trim() === '') {
    return {
      action: 'message_and_ticket',
      otherwise_ticket_type: otherwiseType,
      reason: 'destination_missing',
    };
  }

  if (safe.transfer_hours_known !== true) {
    return {
      action: 'message_and_ticket',
      otherwise_ticket_type: otherwiseType,
      reason: 'transfer_hours_unknown',
    };
  }

  if (safe.within_transfer_hours !== true) {
    return {
      action: 'message_and_ticket',
      otherwise_ticket_type: otherwiseType,
      reason: 'outside_transfer_hours',
    };
  }

  if (safe.someone_available !== true) {
    return {
      action: 'message_and_ticket',
      otherwise_ticket_type: otherwiseType,
      reason: 'nobody_available',
    };
  }

  return {
    action: 'transfer',
    otherwise_ticket_type: null,
    reason: 'transfer_eligible',
  };
}
