const defineModel = require('./sqlModel');
const Lead = defineModel('Lead', 'leads', { name: 'name', email: 'email', phone: 'phone', organization: 'organization', source: 'source', stage: 'stage', dealValue: 'deal_value', probability: 'probability', expectedCloseDate: 'expected_close_date', priority: 'priority', convertedAt: 'converted_at', assignedTo: 'assigned_to', createdBy: 'created_by', notes: 'notes' }, { source: 'Other', stage: 'New', dealValue: 0, probability: 20, priority: 'Medium' }, { assignedTo: { model: 'User' } });
Object.defineProperty(Lead.prototype, 'score', { get() {
  let score = 10;
  if (this.email) score += 15;
  if (this.phone) score += 15;
  if (this.organization) score += 15;
  if (['Referral', 'Event'].includes(this.source)) score += 15;
  else if (['Website', 'Email Campaign'].includes(this.source)) score += 10;
  if ((this.dealValue || 0) >= 10000) score += 15;
  else if ((this.dealValue || 0) >= 1000) score += 10;
  if (['Qualified', 'Proposal', 'Negotiation'].includes(this.stage)) score += 15;
  if (this.expectedCloseDate) score += 5;
  return Math.min(score, 100);
} });
module.exports = Lead;
