import { fsTools } from './fs';
import { terminalTools } from './terminal';
import { gitTools } from './git';

export const ideTools = [
  ...fsTools,
  ...terminalTools,
  ...gitTools,
];