import { LightningElement, api, track } from 'lwc';
import BUTTON_LABEL from '@salesforce/label/c.Dad_Jokes_Button_Label';
const calloutURI = 'https://icanhazdadjoke.com';

export default class DadJokes extends LightningElement {
    _jokeOverride = null;
    labels={BUTTON_LABEL};
    receivedMessage = '';

    @api 
    get jokeOverride() {
        return this._jokeOverride;
    }
    set jokeOverride(value) {
        if(value) {
            this.receivedMessage = value;
        }
        this._jokeOverride = value;
    }
  
        
    connectedCallback() {
        if(!this.jokeOverride) {
            this.getTheJoke();
        }
    }

    getTheJoke() {
        fetch(calloutURI, {
            method: "GET",
            headers: {
                "Accept": "application/json"
              }
        }).then(
            (response) => {
                if (response.ok) {
                    return response.json();
                } 
            }
        ).then(responseJSON => {
            this.receivedMessage = responseJSON.joke;
            console.log(this.receivedMessage);
        })
        .catch(error => {
            console.error(error);
        })
    }

    handleGetJoke(event) {
        this.getTheJoke();
    }
}