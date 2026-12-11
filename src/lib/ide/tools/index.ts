import { fsTools } from './fs';
import { terminalTools } from './terminal';
import { gitTools } from './git';
import { browserTools } from './browser';

export const ideTools = [
  ...fsTools,
  ...terminalTools,
  ...gitTools,
  ...browserTools,
];
