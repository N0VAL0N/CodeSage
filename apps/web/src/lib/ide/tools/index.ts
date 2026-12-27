import { fsTools } from './fs';
import { terminalTools } from './terminal';
import { gitTools } from './git';
import { browserTools } from './browser';
import { graphTools } from './graph';
import { searchTools } from './search';
import { symbolTools } from './symbols';
import { githubTools } from './github';

export const ideTools = [
  ...fsTools,
  ...terminalTools,
  ...gitTools,
  ...browserTools,
  ...searchTools,
  ...symbolTools,
  ...graphTools,
  ...githubTools,
];

