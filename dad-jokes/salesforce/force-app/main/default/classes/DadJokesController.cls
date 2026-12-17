public with sharing class DadJokesController {
    @AuraEnabled // Ensure that cacheable is not set to true
    public static String getRandomDadJoke() {
        List<Dad_Joke__mdt> jokes = [SELECT Joke__c FROM Dad_Joke__mdt ORDER BY Label];
        if (!jokes.isEmpty()) {
            Integer randomIndex = Math.mod(Math.abs(Crypto.getRandomInteger()), jokes.size());
            return jokes[randomIndex].Joke__c;
        }
        return 'No jokes available at the moment.';
    }
}