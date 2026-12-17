import { LightningElement, api } from 'lwc';
import BUTTON_LABEL from '@salesforce/label/c.Dad_Jokes_Button_Label';
import getRandomDadJoke from '@salesforce/apex/DadJokesController.getRandomDadJoke';

export default class EzDadJokes extends LightningElement {
    _jokeOverride = null;
    labels = { BUTTON_LABEL };
    receivedMessage = '';

    @api
    get jokeOverride() {
        return this._jokeOverride;
    }
    set jokeOverride(value) {
        if (value) {
            this.receivedMessage = value;
        }
        this._jokeOverride = value;
    }

    connectedCallback() {
        if (!this.jokeOverride) {
            this.getTheJoke();
        }
    }

    getTheJoke() {
        getRandomDadJoke()
            .then(result => {
                this.receivedMessage = result;
            })
            .catch(error => {
                this.receivedMessage = 'No jokes available at the moment.';
                console.error('Error fetching joke:', error);
            });
    }

    handleGetJoke() {
        this.getTheJoke();
    }
}