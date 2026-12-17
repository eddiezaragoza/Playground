@isTest
private class DadJokesTest {

    @isTest
    static void testGetRandomDadJoke() {
        String joke = DadJokesController.getRandomDadJoke();
        System.assertNotEquals(null, joke, 'Should return a joke or fallback message');
    }

    @isTest
    static void testGenerateRandomNumber() {
        List<Integer> maxNumbers = new List<Integer>{ 10, 50, 100 };
        List<Integer> results = RandomNumberGeneratorDadJokes.generateRandomNumber(maxNumbers);
        System.assertEquals(3, results.size(), 'Should return one result per input');
        for (Integer i = 0; i < maxNumbers.size(); i++) {
            System.assert(results[i] >= 1 && results[i] <= maxNumbers[i],
                'Random number should be between 1 and ' + maxNumbers[i]);
        }
    }
}