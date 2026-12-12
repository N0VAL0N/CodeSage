import { fsTools } from './fs';
import { terminalTools } from './terminal';
import { gitTools } from './git';
import { browserTools } from './browser';
import { searchTools } from './search';

export const ideTools = [
  ...fsTools,
  ...terminalTools,
  ...gitTools,
  ...browserTools,
  ...searchTools,
];

