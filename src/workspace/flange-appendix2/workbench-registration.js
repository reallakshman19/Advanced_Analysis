/**
 * Registration of the flange Appendix 2 hand calculation panel with the
 * LAFEA workbench, following the template panel's registration: the panel is
 * passed as an accessory panel through the public mountLafeaWorkbench option.
 * UI composition only.
 */

import { mountLafeaWorkbench, validateLafeaAccessoryPanelDescriptor } from '../lafea-workbench.js';
import { createFlangeAppendix2AccessoryPanelDescriptor } from './flange-appendix2-accessory-panel.js';

export const FLANGE_APPENDIX2_WORKBENCH_REGISTRATION_STATUS = 'LIVE_UI_COMPOSITION_ONLY';
export const FLANGE_APPENDIX2_WORKBENCH_REGISTRATION_AUTHORITY = Object.freeze({
  liveUiComposition: true,
  empiricalHandCalculation: true,
  workbenchImport: false,
  engineExecution: false,
  lifecycleRegistration: false,
  releasePromotion: false,
});

export function createFlangeAppendix2WorkbenchRegistration({ panelOptions = {}, workbenchOptions = {}, extraPanels = [] } = {}) {
  if (Object.prototype.hasOwnProperty.call(workbenchOptions, 'accessoryPanels')) {
    throw new TypeError('Pass other accessory panels through extraPanels, not workbenchOptions.accessoryPanels.');
  }
  const descriptor = validateLafeaAccessoryPanelDescriptor(createFlangeAppendix2AccessoryPanelDescriptor(panelOptions));
  return Object.freeze({
    status: FLANGE_APPENDIX2_WORKBENCH_REGISTRATION_STATUS,
    authority: FLANGE_APPENDIX2_WORKBENCH_REGISTRATION_AUTHORITY,
    descriptor,
    mountOptions: Object.freeze({ ...workbenchOptions, accessoryPanels: Object.freeze([...extraPanels, descriptor]) }),
  });
}

export function mountLafeaFlangeAppendix2Workbench(rootElement, options = {}) {
  return mountLafeaWorkbench(rootElement, createFlangeAppendix2WorkbenchRegistration(options).mountOptions);
}
