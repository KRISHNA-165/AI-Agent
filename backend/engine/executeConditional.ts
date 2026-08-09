export async function executeConditional(config: any, contextInput: any) {
  const condition = config.condition || {};
  const field = condition.field || 'sentiment';
  const operator = condition.operator || 'equals';
  const expectedValue = condition.value;

  // Extract actual field value from previous step output or context
  let actualValue: any = undefined;
  if (contextInput && typeof contextInput === 'object') {
    actualValue = contextInput[field];
    if (actualValue === undefined && contextInput.output) {
      actualValue = contextInput.output[field];
    }
  }

  let passed = false;
  if (operator === 'equals' || operator === '==') {
    passed = String(actualValue).toLowerCase() === String(expectedValue).toLowerCase();
  } else if (operator === 'not_equals' || operator === '!=') {
    passed = String(actualValue).toLowerCase() !== String(expectedValue).toLowerCase();
  } else if (operator === 'contains') {
    passed = String(actualValue).toLowerCase().includes(String(expectedValue).toLowerCase());
  } else if (operator === 'exists') {
    passed = actualValue !== undefined && actualValue !== null;
  } else {
    passed = Boolean(actualValue);
  }

  const targetStepOrder = passed ? config.on_true : config.on_false;

  return {
    output: {
      condition_evaluated: condition,
      actual_value: actualValue,
      passed,
      branch_decision: passed ? 'on_true' : 'on_false',
      target_step_order: targetStepOrder || null
    },
    attempts: 1
  };
}
