import {state} from './front/app/core.ts';
import {installCrewDepartureOpenState} from './front/crew-departure-open-state.ts';
import './front/app/actions.ts';

installCrewDepartureOpenState(state);
