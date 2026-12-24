import { fsTools } from './fs';
import { terminalTools } from './terminal';
import { gitTools } from './git';
import { browserTools } from './browser';
import { graphTools } from './graph';
import { searchTools } from './search';
import { symbolTools } from './symbols';

export const ideTools = [
  ...fsTools,
  ...terminalTools,
  ...gitTools,
  ...browserTools,
  ...searchTools,
  ...symbolTools,
  ...graphTools,
];

