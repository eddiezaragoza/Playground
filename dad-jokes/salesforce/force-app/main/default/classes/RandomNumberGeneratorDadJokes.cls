/* 
Jokes are all managed in the Dad Jokes custom metadata type. 
Feel free to add or remove as needed from the list and be sure to name the records numerically, 
this is how they are pulled after a random number is generated in the flow. 
If you enjoyed and want to buy me a coffee, I'd appreciate the caffeine, thanks! =)

https://www.buymeacoffee.com/eddiez63
*/

public class RandomNumberGeneratorDadJokes {
    @InvocableMethod(label='Generate Random Number' description='Generates a random number between 1 and the specified max number')
    public static List<Integer> generateRandomNumber(List<Integer> maxNumbers) {
        List<Integer> results = new List<Integer>();
        for(Integer maxNumber : maxNumbers) {
            Integer randomNumber = Math.floor(Math.random() * maxNumber).intValue() + 1;
            results.add(randomNumber);
        }
        return results;
    }
}